import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  SOURCES,
  RETENTION_DAYS,
  MIN_TOTAL_ITEMS,
  classifyText,
  normalizeSourceItems,
  pruneOldArticles,
  mergeSourceResults,
  computeMomentumPercentages,
  getCategoryForFirmType,
  toIsoDate,
  dedupeByUrl,
  extractJsonLdItems,
  buildSecItems,
  mergeWithHistory,
  getSecUserAgent,
} from "../scripts/sync.mjs";
import * as cheerio from "cheerio";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ARTICLES_PATH = path.resolve(__dirname, "..", "data", "articles.json");

describe("Configured companies", () => {
  it("has a non-empty SOURCES registry with valid required fields and unique IDs", () => {
    assert.ok(Array.isArray(SOURCES) && SOURCES.length > 0, "SOURCES must be a non-empty array");

    const seenIds = new Set();

    for (const source of SOURCES) {
      assert.equal(typeof source.id, "string", "source.id must be a string");
      assert.ok(source.id.trim().length > 0, "source.id must be non-empty");
      assert.ok(!seenIds.has(source.id), `Duplicate source.id found: ${source.id}`);
      seenIds.add(source.id);

      assert.equal(typeof source.firm, "string", `source.firm must be a string (${source.id})`);
      assert.ok(source.firm.trim().length > 0, `source.firm must be non-empty (${source.id})`);

      assert.equal(typeof source.firmType, "string", `source.firmType must be a string (${source.id})`);
      assert.ok(source.firmType.trim().length > 0, `source.firmType must be non-empty (${source.id})`);

      assert.equal(typeof source.type, "string", `source.type must be a string (${source.id})`);
      assert.ok(source.type.trim().length > 0, `source.type must be non-empty (${source.id})`);

      assert.equal(typeof source.url, "string", `source.url must be a string (${source.id})`);
      assert.ok(source.url.trim().length > 0, `source.url must be non-empty (${source.id})`);
      assert.doesNotThrow(
        () => {
          const parsed = new URL(source.url);
          assert.ok(
            parsed.protocol === "http:" || parsed.protocol === "https:",
            `source.url must use http(s) (${source.id})`
          );
        },
        `source.url must be a valid URL (${source.id})`
      );
    }
  });
});

describe("onlyAi source filter", () => {
  it("keeps AI-related articles and skips non-AI articles when onlyAi is true", () => {
    const source = {
      id: "test-asset-manager",
      firm: "State Street",
      firmType: "Asset Manager",
      series: "Featured Insights",
      contentType: "article",
      type: "html",
      onlyAi: true,
    };
    const rawItems = [
      {
        title: "Hyperscale data center buildout and GPU chip demand",
        url: "https://example.com/ai-infra",
        publishedAt: "2026-12-01T00:00:00.000Z",
        summary: "AI infrastructure capex is accelerating across datacenters and power.",
        fullText: "AI infrastructure capex is accelerating across datacenters and power.",
      },
      {
        title: "Quarterly municipal bond yields and treasury outlook",
        url: "https://example.com/bonds",
        publishedAt: "2026-12-01T00:00:00.000Z",
        summary: "Fixed income duration positioning for Q4.",
        fullText: "Fixed income duration positioning for Q4.",
      },
    ];

    const { items, filteredOutCount } = normalizeSourceItems(source, rawItems, {});
    assert.equal(items.length, 1);
    assert.equal(items[0].url, "https://example.com/ai-infra");
    assert.equal(filteredOutCount, 1);
  });
});

describe("AI 4-layer classification", () => {
  it("classifies Datacenters, Chip Development, Compute, and Power accurately", () => {
    const dc = classifyText("Hyperscale data center buildout with liquid cooling", "");
    assert.ok(dc.aiLayers.includes("Datacenters"));
    assert.equal(dc.isAiRelated, true);

    const chips = classifyText("Next-gen Blackwell GPUs and HBM silicon", "");
    assert.ok(chips.aiLayers.includes("Chip Development"));
    assert.equal(chips.isAiRelated, true);

    const compute = classifyText("Scaling AI inference across GPU clusters", "");
    assert.ok(compute.aiLayers.includes("Compute"));
    assert.equal(compute.isAiRelated, true);

    const power = classifyText("Nuclear SMRs and grid capacity for powering AI", "");
    assert.ok(power.aiLayers.includes("Power"));
    assert.equal(power.isAiRelated, true);
  });

  it("marks non-AI macro content as not AI-related", () => {
    const macro = classifyText("Quarterly bond yield outlook", "Fixed income duration positioning");
    assert.deepEqual(macro.aiLayers, []);
    assert.equal(macro.isAiRelated, false);
  });
});

describe("90-day pruning & URL deduplication", () => {
  it("prunes by publishedAt, and ages out undated items by firstSeenAt", () => {
    const now = new Date("2026-12-02T00:00:00.000Z");
    const items = [
      { id: "recent", publishedAt: "2026-11-15T00:00:00.000Z" },
      { id: "boundary", publishedAt: "2026-09-03T00:00:00.000Z" },
      { id: "old", publishedAt: "2026-08-01T00:00:00.000Z" },
      { id: "undated-new", publishedAt: null, firstSeenAt: "2026-11-30T00:00:00.000Z" },
      { id: "undated-old", publishedAt: null, firstSeenAt: "2026-07-01T00:00:00.000Z" },
    ];

    const kept = pruneOldArticles(items, now, RETENTION_DAYS);
    assert.deepEqual(
      kept.map((i) => i.id),
      ["recent", "boundary", "undated-new"]
    );
  });

  it("deduplicates identical URLs regardless of trailing slashes or casing", () => {
    const results = [
      {
        statusEntry: { id: "s1", status: "ok" },
        items: [
          { id: "a1", url: "https://example.com/Post-One/", _fullText: "one" },
        ],
      },
      {
        statusEntry: { id: "s2", status: "ok" },
        items: [
          { id: "a2", url: "https://EXAMPLE.com/post-one", _fullText: "dup" },
          { id: "a3", url: "https://example.com/post-two", _fullText: "two" },
        ],
      },
    ];

    const { allItems } = mergeSourceResults(results);
    assert.equal(allItems.length, 2);
    assert.deepEqual(
      allItems.map((i) => i.id),
      ["a1", "a3"]
    );
  });
});

describe("0-hit momentum math", () => {
  it("returns 0% for all segments with no NaN when total is 0", () => {
    const pct = computeMomentumPercentages({ total: 0, fin: 0, chip: 0, cloud: 0 });
    assert.deepEqual(pct, { finPct: 0, chipPct: 0, cloudPct: 0 });
    assert.equal(Number.isNaN(pct.finPct), false);
    assert.equal(Number.isNaN(pct.chipPct), false);
    assert.equal(Number.isNaN(pct.cloudPct), false);
  });

  it("computes percentages summing to 100 for non-zero totals", () => {
    const pct = computeMomentumPercentages({ total: 10, fin: 5, chip: 3, cloud: 2 });
    assert.equal(pct.finPct, 50);
    assert.equal(pct.chipPct, 30);
    assert.equal(pct.cloudPct, 20);
  });
});

describe("data/articles.json schema validity", () => {
  it("has valid top-level structure, required item fields, and respects 90-day retention", async () => {
    const raw = await fs.readFile(ARTICLES_PATH, "utf8");
    const data = JSON.parse(raw);

    assert.equal(typeof data.generatedAt, "string");
    assert.ok(!Number.isNaN(Date.parse(data.generatedAt)));
    assert.ok(Array.isArray(data.items));
    assert.ok(Array.isArray(data.sourceStatus));
    assert.equal(data.summary.totalItems, data.items.length);
    assert.ok(
      data.items.length >= MIN_TOTAL_ITEMS,
      `Expected at least ${MIN_TOTAL_ITEMS} items, got ${data.items.length}`
    );

    const validLayers = new Set([
      "Datacenters",
      "Chip Development",
      "Compute",
      "Power",
    ]);
    const cutoffMs =
      Date.parse(data.generatedAt) - RETENTION_DAYS * 24 * 60 * 60 * 1000;

    for (const item of data.items) {
      assert.equal(typeof item.id, "string");
      assert.equal(typeof item.firm, "string");
      assert.equal(typeof item.title, "string");
      assert.equal(typeof item.url, "string");
      assert.equal(typeof item.isAiRelated, "boolean");
      assert.ok(Array.isArray(item.aiLayers));
      for (const layer of item.aiLayers) {
        assert.ok(validLayers.has(layer), `Unexpected AI layer: ${layer}`);
      }
      if (item.contentType === "filing" && item.firm !== "Blackstone") {
        assert.ok(!/Blackstone/.test(item.title), `Mislabeled filing: ${item.firm} — ${item.title}`);
      }
      assert.equal(typeof item.firstSeenAt, "string", `Missing firstSeenAt: ${item.title}`);
      if (item.publishedAt) {
        const ts = Date.parse(item.publishedAt);
        assert.ok(!Number.isNaN(ts), `Invalid publishedAt: ${item.publishedAt}`);
        assert.ok(
          ts >= cutoffMs - 24 * 60 * 60 * 1000,
          `Article older than ${RETENTION_DAYS} days found: ${item.title} (${item.publishedAt})`
        );
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Pipeline fixes (#1–#5)
// ---------------------------------------------------------------------------

const VRT_SOURCE = SOURCES.find((s) => s.id === "vertiv-sec-edgar");

function fakeSecData(n, cik = 1674101) {
  const arr = (fn) => Array.from({ length: n }, (_, i) => fn(i));
  return {
    cik: String(cik),
    filings: {
      recent: {
        form: arr(() => "8-K"),
        accessionNumber: arr((i) => `0001-26-${String(i).padStart(6, "0")}`),
        primaryDocument: arr((i) => `doc${i}.htm`),
        filingDate: arr(() => "2026-11-20"),
        primaryDocDescription: arr(() => "8-K"),
        items: arr(() => ""),
      },
    },
  };
}

describe("SEC filings use each source's own identity", () => {
  it("labels Vertiv filings as Vertiv (VRT), never Blackstone, and respects maxItems", () => {
    const items = buildSecItems(fakeSecData(20), VRT_SOURCE);
    assert.equal(items.length, VRT_SOURCE.maxItems);
    for (const it of items) {
      assert.match(it.title, /^Vertiv Holdings Co \(VRT\) Form 8-K/);
      assert.ok(!/Blackstone/.test(`${it.title} ${it.summary}`));
      assert.match(it.url, /\/edgar\/data\/1674101\//);
    }
  });

  it("derives CIK from the URL when missing and throws when it cannot", () => {
    const data = fakeSecData(2);
    delete data.cik;
    assert.match(buildSecItems(data, VRT_SOURCE)[0].url, /\/data\/1674101\//);
    assert.throws(() => buildSecItems(data, { ...VRT_SOURCE, url: "https://x/none.json" }), /Missing CIK/);
  });

  it("every sec_json source declares companyName + ticker and no hard-coded userAgent", () => {
    for (const s of SOURCES) {
      assert.equal(s.userAgent, undefined, `${s.id} hard-codes userAgent`);
      if (s.type === "sec_json") {
        assert.ok(s.companyName && s.ticker, `${s.id} missing companyName/ticker`);
      }
    }
  });
});

describe("Category grouping", () => {
  it("only capital firms are 'financial'", () => {
    const cat = (firm) => getCategoryForFirmType(SOURCES.find((s) => s.firm === firm).firmType);
    assert.equal(cat("Equinix"), "infrastructure");
    assert.equal(cat("Vertiv"), "infrastructure");
    assert.equal(cat("GitHub"), "applications");
    assert.equal(cat("Palantir"), "applications");
    assert.equal(cat("Blackstone"), "financial");
    assert.equal(cat("NVIDIA"), "chip_builders");
    assert.equal(getCategoryForFirmType("Unknown"), "other");
  });
});

describe("mergeWithHistory", () => {
  const sources = [
    { id: "weekly", firmType: "Asset Manager", latestOnly: true },
    { id: "feed", firmType: "Investment Bank" },
    { id: "broken", firmType: "Private Equity" },
  ];
  const now = new Date("2026-12-04T00:00:00.000Z");
  const prev = [
    { id: "w-old", sourceId: "weekly", url: "https://a.com/weekly", firstSeenAt: "2026-11-27T00:00:00.000Z" },
    { id: "f-old", sourceId: "feed", url: "https://a.com/f1", firstSeenAt: "2026-11-01T00:00:00.000Z" },
    { id: "f-keep", sourceId: "feed", url: "https://a.com/f0", firstSeenAt: "2026-10-01T00:00:00.000Z" },
    { id: "b-old", sourceId: "broken", url: "https://a.com/b1" },
    { id: "gone", sourceId: "removed-source", url: "https://a.com/gone" },
    { id: "stale-label", sourceId: "feed", url: "https://a.com/f2", title: "old" },
  ];
  const fresh = [
    { id: "w-new", sourceId: "weekly", url: "https://a.com/weekly" },
    { id: "f-old", sourceId: "feed", url: "https://a.com/f1" },
    { id: "f-new", sourceId: "feed", url: "https://a.com/f2/", title: "new" },
  ];
  const status = [
    { id: "weekly", status: "ok" },
    { id: "feed", status: "ok" },
    { id: "broken", status: "error" },
  ];
  const { items } = mergeWithHistory(fresh, prev, status, sources, now);
  const ids = items.map((i) => i.id);

  it("latestOnly source keeps only the newest issue", () => {
    assert.ok(ids.includes("w-new"));
    assert.ok(!ids.includes("w-old"));
  });
  it("preserves history for errored sources and older items of OK sources", () => {
    assert.ok(ids.includes("b-old"));
    assert.ok(ids.includes("f-keep"));
  });
  it("fresh copy wins over a stale same-URL copy", () => {
    assert.ok(!ids.includes("stale-label"));
    assert.equal(items.find((i) => i.id === "f-new").title, "new");
  });
  it("drops items from removed sources and preserves firstSeenAt", () => {
    assert.ok(!ids.includes("gone"));
    assert.equal(items.find((i) => i.id === "f-old").firstSeenAt, "2026-11-01T00:00:00.000Z");
    assert.equal(items.find((i) => i.id === "w-new").firstSeenAt, now.toISOString());
  });
});

describe("Date parsing", () => {
  const now = Date.parse("2026-12-04T00:00:00.000Z");
  it("rejects year-less and non-date strings", () => {
    assert.equal(toIsoDate("Nov 3", now), null);
    assert.equal(toIsoDate("5 min read", now), null);
    assert.equal(toIsoDate("", now), null);
  });
  it("parses ISO and RFC-822 dates", () => {
    assert.equal(toIsoDate("2026-11-20", now), "2026-11-20T00:00:00.000Z");
    assert.equal(toIsoDate("Fri, 20 Nov 2026 10:00:00 GMT", now), "2026-11-20T10:00:00.000Z");
  });
  it("rejects far-future dates", () => {
    assert.equal(toIsoDate("2030-01-01", now), null);
  });
});

describe("HTML extraction", () => {
  it("ignores JSON-LD WebPage nodes and the listing page itself", () => {
    const html = `<script type="application/ld+json">${JSON.stringify([
      { "@type": "WebPage", name: "Insights hub listing page", url: "https://x.com/hub" },
      { "@type": "NewsArticle", headline: "AI datacenter capex surges", url: "https://x.com/hub" },
      { "@type": "NewsArticle", headline: "Real article about chips", url: "https://x.com/a1" },
    ])}</script>`;
    const items = extractJsonLdItems(cheerio.load(html), "https://x.com/hub");
    assert.deepEqual(items.map((i) => i.url), ["https://x.com/a1"]);
  });

  it("dedupes links before slicing so duplicates don't consume slots", () => {
    const raw = [];
    for (let i = 0; i < 15; i += 1) {
      raw.push({ url: `https://x.com/p${i}` }, { url: `https://x.com/P${i}/` });
    }
    const out = dedupeByUrl(raw).slice(0, 10);
    assert.equal(out.length, 10);
    assert.equal(new Set(out.map((i) => i.url.toLowerCase())).size, 10);
  });
});

describe("SEC identity", () => {
  it("uses SEC_IDENTITY when set and falls back cleanly", () => {
    assert.equal(getSecUserAgent({ SEC_IDENTITY: "  Jane Doe jane@example.com " }), "Jane Doe jane@example.com");
    assert.match(getSecUserAgent({}), /SEC_IDENTITY/);
  });
});
