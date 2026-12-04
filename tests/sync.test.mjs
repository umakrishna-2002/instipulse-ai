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
} from "../scripts/sync.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ARTICLES_PATH = path.resolve(__dirname, "..", "data", "articles.json");

const EXPECTED_COMPANIES = [
  "AMD",
  "AWS",
  "Arm",
  "BlackRock",
  "Blackstone",
  "Broadcom",
  "Constellation Energy",
  "Databricks",
  "Digital Realty",
  "Equinix",
  "Fidelity",
  "GitHub",
  "Google",
  "Google Cloud",
  "Google DeepMind",
  "Hugging Face",
  "Intel",
  "J.P. Morgan",
  "Marvell Technology",
  "Micron Technology",
  "Microsoft",
  "Microsoft Azure",
  "Morgan Stanley",
  "NVIDIA",
  "OpenAI",
  "Palantir",
  "Salesforce",
  "Vertiv",
];

describe("Configured companies", () => {
  it("tracks the exact 28 official companies across Capital & 4 AI Economy layers", () => {
    const configured = [...new Set(SOURCES.map((s) => s.firm))].sort();
    assert.deepEqual(configured, EXPECTED_COMPANIES);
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
  it("prunes articles older than 90 days while keeping recent and undated items", () => {
    const now = new Date("2026-12-02T00:00:00.000Z");
    const items = [
      { id: "recent", publishedAt: "2026-11-15T00:00:00.000Z" },
      { id: "boundary", publishedAt: "2026-09-03T00:00:00.000Z" },
      { id: "old", publishedAt: "2026-08-01T00:00:00.000Z" },
      { id: "undated", publishedAt: null },
    ];

    const kept = pruneOldArticles(items, now, RETENTION_DAYS);
    assert.deepEqual(
      kept.map((i) => i.id),
      ["recent", "boundary", "undated"]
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
