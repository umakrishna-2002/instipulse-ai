import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import Parser from "rss-parser";
import * as cheerio from "cheerio";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT_DIR, "data");
const OUTPUT_FILE = path.join(DATA_DIR, "articles.json");
const STATUS_FILE = path.join(DATA_DIR, "sync-status.json");

const FETCH_TIMEOUT_MS = 15000;
const MAX_ITEMS_PER_SOURCE = 25;

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const SEC_USER_AGENT = "InstitutionalResearchTracker/1.0 (contact@institutional-research.org)";

/**
 * Official-only source registry (BlackRock, J.P. Morgan, Morgan Stanley, Blackstone).
 */
const SOURCES = [
  {
    id: "jpm-notes-rss",
    firm: "J.P. Morgan",
    firmType: "Asset Manager",
    series: "Notes on the Week Ahead",
    contentType: "podcast",
    type: "rss",
    url: "https://feed.podbean.com/notesontheweekahead/feed.xml",
    officialPageUrl:
      "https://am.jpmorgan.com/us/en/asset-management/adv/insights/market-insights/notes-on-the-week-ahead/",
  },
  {
    id: "jpm-weekly-recap-html",
    firm: "J.P. Morgan",
    firmType: "Asset Manager",
    series: "Weekly Market Recap",
    contentType: "briefing",
    type: "html",
    url: "https://am.jpmorgan.com/us/en/asset-management/adv/insights/market-insights/market-updates/weekly-market-recap/",
    parser: parseJpmWeeklyRecap,
  },
  {
    id: "ms-thoughts-rss",
    firm: "Morgan Stanley",
    firmType: "Investment Bank",
    series: "Thoughts on the Market",
    contentType: "podcast",
    type: "rss",
    url: "https://rss.art19.com/thoughts-on-the-market",
    officialPageUrl: "https://www.morganstanley.com/ideas/thoughts-on-the-market",
  },
  {
    id: "ms-ideas-html",
    firm: "Morgan Stanley",
    firmType: "Investment Bank",
    series: "Morgan Stanley Ideas",
    contentType: "article",
    type: "html",
    url: "https://www.morganstanley.com/ideas",
    parser: parseMorganStanleyIdeas,
  },
  {
    id: "blackrock-weekly-html",
    firm: "BlackRock",
    firmType: "Asset Manager",
    series: "Weekly Commentary",
    contentType: "briefing",
    type: "html",
    url: "https://www.blackrock.com/corporate/insights/blackrock-investment-institute/publications/weekly-commentary",
    parser: parseBlackRockWeekly,
  },
  {
    id: "blackrock-bii-html",
    firm: "BlackRock",
    firmType: "Asset Manager",
    series: "BlackRock Investment Institute",
    contentType: "article",
    type: "html",
    url: "https://www.blackrock.com/corporate/insights/blackrock-investment-institute",
    parser: parseBlackRockHub,
  },
  {
    id: "blackstone-podcast-rss",
    firm: "Blackstone",
    firmType: "Private Equity",
    series: "Inside Blackstone",
    contentType: "podcast",
    type: "rss",
    url: "https://feed.podbean.com/insideblackstone/feed.xml",
    officialPageUrl: "https://www.blackstone.com/insights/",
  },
  {
    id: "blackstone-sec-edgar",
    firm: "Blackstone",
    firmType: "Private Equity",
    series: "SEC Filings (BX 8-K)",
    contentType: "filing",
    type: "sec_json",
    userAgent: SEC_USER_AGENT,
    url: "https://data.sec.gov/submissions/CIK0001393818.json",
    officialPageUrl:
      "https://www.sec.gov/edgar/browse/?CIK=0001393818",
  },
  {
    id: "blackstone-insights-html",
    firm: "Blackstone",
    firmType: "Private Equity",
    series: "Blackstone Insights",
    contentType: "article",
    type: "html",
    url: "https://www.blackstone.com/insights/",
    parser: parseBlackstoneInsights,
  },
  {
    id: "blackstone-press-html",
    firm: "Blackstone",
    firmType: "Private Equity",
    series: "Blackstone Press Releases",
    contentType: "press",
    type: "html",
    url: "https://www.blackstone.com/news/press/",
    parser: parseBlackstonePress,
  },
];

/**
 * Deterministic AI Infrastructure Layer Rules.
 */
const AI_LAYER_RULES = {
  Datacenters: [
    /\bdata\s*cent(?:er|re)s?\b/i,
    /\bhyperscal(?:e|ers?)\b/i,
    /\bcolocation\b/i,
    /\bdigital\s+infrastructure\b/i,
    /\bqts\b/i,
    /\bairtrunk\b/i,
    /\bserver\s+farms?\b/i,
    /\bliquid\s+cooling\b/i,
    /\bcloud\s+campus(?:es)?\b/i,
  ],
  "Chip Development": [
    /\bsemiconductors?\b/i,
    /\bchips?\b/i,
    /\bchipmakers?\b/i,
    /\bgpus?\b/i,
    /\basics?\b/i,
    /\bnvidia\b/i,
    /\btsmc\b/i,
    /\bbroadcom\b/i,
    /\bfoundr(?:y|ies)\b/i,
    /\bsilicon\b/i,
    /\bwafer(?:s)?\b/i,
    /\bblackwell\b/i,
    /\bhbm\b/i,
  ],
  Compute: [
    /\bcompute\b/i,
    /\bai\s+factor(?:y|ies)\b/i,
    /\bneoclouds?\b/i,
    /\bcloud\s+infrastructure\b/i,
    /\bgpu\s+clusters?\b/i,
    /\btraining\s+clusters?\b/i,
    /\binference\b/i,
    /\bsupercomput(?:er|ing)\b/i,
    /\bai\s+capex\b/i,
    /\bai\s+infrastructure\b/i,
    /\bcomputing\s+power\b/i,
  ],
  Power: [
    /\bpower\s+(?:grid|generation|demand|supply|infrastructure|plant|capacity|efficiency)\b/i,
    /\belectric(?:ity|al\s+grid)\b/i,
    /\bgrid\s+(?:interconnect|modernization|capacity|constraint|upgrade)\b/i,
    /\bnuclear\b/i,
    /\bsmr(?:s)?\b/i,
    /\benergy\s+transition\b/i,
    /\butilit(?:y|ies)\b/i,
    /\bmegawatts?\b/i,
    /\bgigawatts?\b/i,
    /\bbehind-the-meter\b/i,
    /\bbattery\s+storage\b/i,
    /\brenewable\s+(?:energy|power)\b/i,
    /\bnatural\s+gas\b/i,
    /\bpowering\s+ai\b/i,
  ],
};

const GENERAL_AI_PATTERNS = [
  /\bartificial\s+intelligence\b/i,
  /\bAI\b/,
  /\bgenerative\s+ai\b/i,
  /\bgen\s*ai\b/i,
  /\bllm(?:s)?\b/i,
  /\bagentic\b/i,
  /\bopenai\b/i,
  /\banthropic\b/i,
];

function classifyText(title, fullText) {
  const combined = `${title || ""} ${fullText || ""}`;
  const aiLayers = [];

  for (const [layer, patterns] of Object.entries(AI_LAYER_RULES)) {
    if (patterns.some((re) => re.test(combined))) {
      aiLayers.push(layer);
    }
  }

  const isAiRelated =
    aiLayers.length > 0 ||
    GENERAL_AI_PATTERNS.some((re) => re.test(combined));

  return { aiLayers, isAiRelated };
}

function stripHtml(raw) {
  if (!raw) return "";
  return String(raw)
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function stripBoilerplate(text, sourceId) {
  let cleaned = text;
  if (sourceId === "ms-thoughts-rss") {
    // Strip Morgan Stanley's trailing CTA and transcript block from display summary
    cleaned = cleaned
      .replace(/\s*Read more insights from Morgan Stanley\.?\s*/gi, " ")
      .replace(/\s*-{3,}\s*Transcript\s*-{3,}[\s\S]*$/i, "")
      .replace(/\s*Transcript:[\s\S]*$/i, "")
      .trim();
  }
  return cleaned;
}

function cleanText(raw, maxLen = 360) {
  const stripped = stripHtml(raw);
  if (stripped.length <= maxLen) return stripped;
  return `${stripped.slice(0, maxLen - 1).trimEnd()}…`;
}

function toIsoDate(value) {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

function resolveUrl(href, baseUrl) {
  if (!href) return null;
  try {
    return new URL(href, baseUrl).toString();
  } catch {
    return null;
  }
}

function makeId(firm, url, title) {
  const hash = crypto
    .createHash("sha256")
    .update(`${firm}|${url || ""}|${title || ""}`)
    .digest("hex")
    .slice(0, 12);
  return `${firm.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${hash}`;
}

async function fetchWithTimeout(url, customUserAgent) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": customUserAgent || USER_AGENT,
        Accept:
          "application/atom+xml,application/rss+xml,application/xml,text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      },
      redirect: "follow",
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Extract JSON-LD articles/news if embedded in the HTML page.
 */
function extractJsonLdItems($, baseUrl) {
  const results = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const parsed = JSON.parse($(el).text());
      const nodes = Array.isArray(parsed)
        ? parsed
        : parsed["@graph"]
          ? parsed["@graph"]
          : [parsed];
      for (const node of nodes) {
        const type = Array.isArray(node["@type"])
          ? node["@type"].join(",")
          : String(node["@type"] || "");
        if (/Article|NewsArticle|Report|BlogPosting|WebPage/i.test(type)) {
          const title = cleanText(node.headline || node.name, 200);
          const url = resolveUrl(
            node.url || node.mainEntityOfPage?.["@id"] || baseUrl,
            baseUrl
          );
          if (title && title.length > 10 && url) {
            const summary = cleanText(node.description || "");
            results.push({
              title,
              url,
              publishedAt: toIsoDate(node.datePublished || node.dateModified),
              summary,
              fullText: stripHtml(node.description || ""),
            });
          }
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  });
  return results;
}

/**
 * Source-specific HTML parsers
 */
function parseBlackRockWeekly(html, source) {
  const $ = cheerio.load(html);
  const items = [];

  const pageTitle =
    cleanText($("h1").first().text(), 220) ||
    cleanText($('meta[property="og:title"]').attr("content"), 220);
  const metaDesc = cleanText(
    $('meta[name="description"]').attr("content") ||
      $('meta[property="og:description"]').attr("content"),
    360
  );
  const bodySnippet = stripHtml($("main").text()).slice(0, 4000);
  const pubDate = toIsoDate(
    $('meta[property="article:published_time"]').attr("content") ||
      $("time").first().attr("datetime") ||
      $("time").first().text()
  );

  if (pageTitle && pageTitle.length > 8) {
    items.push({
      title: pageTitle,
      url: source.url,
      publishedAt: pubDate,
      summary: metaDesc,
      fullText: `${metaDesc} ${bodySnippet}`,
    });
  }

  for (const ld of extractJsonLdItems($, source.url)) {
    items.push(ld);
  }

  $("a[href*='/blackrock-investment-institute/']").each((_, el) => {
    const href = $(el).attr("href");
    const url = resolveUrl(href, source.url);
    const text = cleanText($(el).text(), 180);
    if (
      url &&
      text.length >= 22 &&
      /publications|weekly-commentary|outlook/i.test(url) &&
      !/download|subscribe|read more|view all/i.test(text)
    ) {
      items.push({
        title: text,
        url,
        publishedAt: null,
        summary: "",
        fullText: text,
      });
    }
  });

  return items;
}

function parseBlackRockHub(html, source) {
  const $ = cheerio.load(html);
  const items = [...extractJsonLdItems($, source.url)];

  $("a[href*='/blackrock-investment-institute/publications/']").each((_, el) => {
    const href = $(el).attr("href");
    const url = resolveUrl(href, source.url);
    const card = $(el).closest("article, div, li, section");
    const heading = cleanText(
      $(el).find("h2, h3, h4").first().text() || $(el).text(),
      200
    );
    const desc = cleanText(card.find("p").first().text(), 320);
    const dateText =
      card.find("time").first().attr("datetime") ||
      card.find("time, [class*='date']").first().text();

    if (
      url &&
      heading.length >= 18 &&
      !/read more|view all|learn more|download/i.test(heading)
    ) {
      items.push({
        title: heading,
        url,
        publishedAt: toIsoDate(dateText),
        summary: desc !== heading ? desc : "",
        fullText: `${heading} ${desc}`,
      });
    }
  });

  return items;
}

function parseJpmWeeklyRecap(html, source) {
  const $ = cheerio.load(html);
  const items = [];

  const title =
    cleanText($("h1").first().text(), 200) ||
    cleanText($('meta[property="og:title"]').attr("content"), 200);
  const desc = cleanText(
    $('meta[name="description"]').attr("content") ||
      $('meta[property="og:description"]').attr("content") ||
      $("main p").first().text(),
    360
  );
  const bodySnippet = stripHtml($("main").text()).slice(0, 4000);
  const dateText =
    $("time").first().attr("datetime") ||
    $("time, [class*='date']").first().text();

  if (title && title.length > 8) {
    items.push({
      title,
      url: source.url,
      publishedAt: toIsoDate(dateText),
      summary: desc,
      fullText: `${desc} ${bodySnippet}`,
    });
  }

  for (const ld of extractJsonLdItems($, source.url)) {
    items.push(ld);
  }

  $("a[href*='market-insights']").each((_, el) => {
    const url = resolveUrl($(el).attr("href"), source.url);
    const text = cleanText($(el).text(), 180);
    if (
      url &&
      text.length >= 22 &&
      /weekly-market-recap|notes-on-the-week-ahead|market-bulletin|guide-to-the-markets/i.test(
        url
      ) &&
      !/read more|view all|download/i.test(text)
    ) {
      items.push({
        title: text,
        url,
        publishedAt: null,
        summary: "",
        fullText: text,
      });
    }
  });

  return items;
}

function parseMorganStanleyIdeas(html, source) {
  const $ = cheerio.load(html);
  const items = [...extractJsonLdItems($, source.url)];

  $("a[href^='/ideas/'], a[href^='https://www.morganstanley.com/ideas/']").each(
    (_, el) => {
      const href = $(el).attr("href");
      const url = resolveUrl(href, source.url);
      if (!url || url === source.url || /\/ideas\/?$/.test(url)) return;
      const card = $(el).closest("article, li, div");
      const title = cleanText(
        $(el).find("h2, h3, h4").first().text() || $(el).text(),
        200
      );
      const desc = cleanText(card.find("p").first().text(), 320);
      const dateText =
        card.find("time").first().attr("datetime") ||
        card.find("time, [class*='date']").first().text();

      if (
        title.length >= 18 &&
        !/read more|listen now|view all|explore/i.test(title)
      ) {
        items.push({
          title,
          url,
          publishedAt: toIsoDate(dateText),
          summary: desc !== title ? desc : "",
          fullText: `${title} ${desc}`,
        });
      }
    }
  );

  return items;
}

function parseBlackstoneInsights(html, source) {
  const $ = cheerio.load(html);
  const items = [...extractJsonLdItems($, source.url)];

  $("a[href*='/insights/publication/'], a[href*='/insights/']").each((_, el) => {
    const href = $(el).attr("href");
    const url = resolveUrl(href, source.url);
    if (
      !url ||
      url === source.url ||
      /\/insights\/?$/.test(url) ||
      /\/insights\/(category|tag|page)\//i.test(url)
    ) {
      return;
    }
    const card = $(el).closest("article, li, div");
    const title = cleanText(
      $(el).find("h2, h3, h4").first().text() || $(el).text(),
      200
    );
    const desc = cleanText(card.find("p").first().text(), 320);
    const dateText =
      card.find("time").first().attr("datetime") ||
      card.find("time, [class*='date']").first().text();

    if (
      title.length >= 18 &&
      !/read more|learn more|view all|market views|inside blackstone/i.test(
        title
      )
    ) {
      items.push({
        title,
        url,
        publishedAt: toIsoDate(dateText),
        summary: desc !== title ? desc : "",
        fullText: `${title} ${desc}`,
      });
    }
  });

  return items;
}

function parseBlackstonePress(html, source) {
  const $ = cheerio.load(html);
  const items = [...extractJsonLdItems($, source.url)];

  $("a[href*='/news/press/']").each((_, el) => {
    const href = $(el).attr("href");
    const url = resolveUrl(href, source.url);
    if (!url || url === source.url || /\/news\/press\/?$/.test(url)) return;
    const card = $(el).closest("article, li, div");
    const title = cleanText(
      $(el).find("h2, h3, h4").first().text() || $(el).text(),
      220
    );
    const dateText =
      card.find("time").first().attr("datetime") ||
      card.find("time, [class*='date']").first().text();

    if (title.length >= 20 && !/read more|view all/i.test(title)) {
      items.push({
        title,
        url,
        publishedAt: toIsoDate(dateText),
        summary: "",
        fullText: title,
      });
    }
  });

  return items;
}

async function fetchRssSource(source, rssParser) {
  const xml = await fetchWithTimeout(source.url, source.userAgent);
  const feed = await rssParser.parseString(xml);
  const rawItems = (feed.items || []).slice(0, MAX_ITEMS_PER_SOURCE);

  return rawItems
    .map((entry) => {
      const title = cleanText(entry.title, 220);
      const url = entry.link || entry.enclosure?.url || source.officialPageUrl;

      // Full text used for deterministic AI-layer classification BEFORE trimming
      const fullText = stripHtml(
        entry.content || entry["content:encoded"] || entry.contentSnippet || entry.summary || ""
      );

      // Clean summary for UI display (with Morgan Stanley transcript boilerplate stripped)
      const cleanedForDisplay = stripBoilerplate(
        stripHtml(entry.contentSnippet || entry.summary || entry.content || ""),
        source.id
      );
      const summary = cleanText(cleanedForDisplay, 360);

      const publishedAt = toIsoDate(
        entry.isoDate || entry.pubDate || entry.updated
      );
      if (!title || !url) return null;
      return { title, url, publishedAt, summary, fullText };
    })
    .filter(Boolean);
}

async function fetchHtmlSource(source) {
  const html = await fetchWithTimeout(source.url, source.userAgent);
  const parsed = source.parser(html, source);
  return parsed.slice(0, MAX_ITEMS_PER_SOURCE);
}

async function fetchSecJsonSource(source) {
  const raw = await fetchWithTimeout(source.url, source.userAgent);
  const data = JSON.parse(raw);
  const recent = data?.filings?.recent;
  if (!recent || !Array.isArray(recent.form)) return [];

  const cikNumeric = String(Number(data.cik || "1393818"));
  const items = [];
  for (let i = 0; i < recent.form.length && items.length < 15; i += 1) {
    const form = recent.form[i];
    if (form !== "8-K" && form !== "10-Q" && form !== "10-K") continue;
    const accession = recent.accessionNumber?.[i];
    const primaryDoc = recent.primaryDocument?.[i];
    const filingDate = recent.filingDate?.[i];
    const desc = recent.primaryDocDescription?.[i] || "";
    const itemsCode = recent.items?.[i];
    if (!accession || !primaryDoc) continue;

    const accessionNoDash = accession.replace(/-/g, "");
    const url = `https://www.sec.gov/Archives/edgar/data/${cikNumeric}/${accessionNoDash}/${primaryDoc}`;
    const itemLabel = Array.isArray(itemsCode) && itemsCode.length > 0
      ? `Items ${itemsCode.join(", ")}`
      : desc || "Current Report";
    const title = `Blackstone Inc. (BX) Form ${form} — ${itemLabel}`;
    const summary = `Official SEC EDGAR filing (${form}) filed by Blackstone Inc. on ${filingDate}. Accession: ${accession}.`;

    items.push({
      title,
      url,
      publishedAt: toIsoDate(filingDate),
      summary,
      fullText: `${title} ${summary}`,
    });
  }
  return items;
}

async function main() {
  const rssParser = new Parser();
  const sourceStatus = [];
  const allItems = [];

  console.log(`Syncing ${SOURCES.length} official sources...`);

  const results = await Promise.all(
    SOURCES.map(async (source) => {
      try {
        const rawItems =
          source.type === "rss"
            ? await fetchRssSource(source, rssParser)
            : source.type === "sec_json"
              ? await fetchSecJsonSource(source)
              : await fetchHtmlSource(source);

        // Deduplicate within source by URL
        const seenInSource = new Set();
        const normalized = [];
        for (const item of rawItems) {
          const key = item.url.replace(/\/+$/, "").toLowerCase();
          if (seenInSource.has(key)) continue;
          seenInSource.add(key);

          // Classify against full un-truncated text
          const { aiLayers, isAiRelated } = classifyText(
            item.title,
            item.fullText || item.summary
          );

          normalized.push({
            id: makeId(source.firm, item.url, item.title),
            firm: source.firm,
            firmType: source.firmType,
            series: source.series,
            sourceId: source.id,
            contentType: source.contentType,
            title: item.title,
            url: item.url,
            publishedAt: item.publishedAt,
            summary: item.summary,
            aiLayers,
            isAiRelated,
          });
        }

        const statusEntry = {
          id: source.id,
          firm: source.firm,
          series: source.series,
          type: source.type,
          url: source.url,
          officialPageUrl: source.officialPageUrl || source.url,
          status: normalized.length > 0 ? "ok" : "empty",
          itemCount: normalized.length,
          error:
            normalized.length === 0
              ? "Fetched successfully but no matching article links were extracted (page may be JS-rendered)."
              : null,
        };

        console.log(
          `  [${statusEntry.status.toUpperCase()}] ${source.firm} — ${source.series}: ${normalized.length} items`
        );
        return { statusEntry, items: normalized };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const statusEntry = {
          id: source.id,
          firm: source.firm,
          series: source.series,
          type: source.type,
          url: source.url,
          officialPageUrl: source.officialPageUrl || source.url,
          status: "error",
          itemCount: 0,
          error: message,
        };
        console.warn(
          `  [ERROR] ${source.firm} — ${source.series}: ${message}`
        );
        return { statusEntry, items: [] };
      }
    })
  );

  const globalSeen = new Set();
  for (const { statusEntry, items } of results) {
    sourceStatus.push(statusEntry);
    for (const item of items) {
      const dedupKey = item.url.replace(/\/+$/, "").toLowerCase();
      if (globalSeen.has(dedupKey)) continue;
      globalSeen.add(dedupKey);
      allItems.push(item);
    }
  }

  // Sort newest first; undated items go after dated ones
  allItems.sort((a, b) => {
    if (a.publishedAt && b.publishedAt) {
      return new Date(b.publishedAt) - new Date(a.publishedAt);
    }
    if (a.publishedAt) return -1;
    if (b.publishedAt) return 1;
    return a.firm.localeCompare(b.firm);
  });

  // Compute summary stats
  const byFirm = {};
  const byAiLayer = {
    Datacenters: 0,
    "Chip Development": 0,
    Compute: 0,
    Power: 0,
  };
  let aiRelatedCount = 0;

  for (const item of allItems) {
    byFirm[item.firm] = (byFirm[item.firm] || 0) + 1;
    if (item.isAiRelated) aiRelatedCount += 1;
    for (const layer of item.aiLayers) {
      byAiLayer[layer] = (byAiLayer[layer] || 0) + 1;
    }
  }

  const generatedAt = new Date().toISOString();
  const summary = {
    totalItems: allItems.length,
    aiRelatedCount,
    byFirm,
    byAiLayer,
  };

  const payload = {
    generatedAt,
    summary,
    sourceStatus,
    items: allItems,
  };

  const statusPayload = {
    generatedAt,
    summary,
    sourceStatus,
  };

  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(OUTPUT_FILE, JSON.stringify(payload, null, 2), "utf8");
  await fs.writeFile(STATUS_FILE, JSON.stringify(statusPayload, null, 2), "utf8");

  console.log(`\nWrote ${allItems.length} total items to ${OUTPUT_FILE}`);
  console.log(`Wrote sync status to ${STATUS_FILE}`);
  console.log(`AI-related items: ${aiRelatedCount}`);
  console.log("By Firm:", byFirm);
  console.log("By AI Layer:", byAiLayer);
}

main().catch((err) => {
  console.error("Fatal sync error:", err);
  process.exit(1);
});
