const STORAGE_SAVED = "ai_wire_saved_v1";
const STORAGE_THEME = "ai_wire_theme_v1";

const LAYER_META = {
  capital: { label: "Capital & Research", color: "var(--c-capital)" },
  chips: { label: "L1 · Chips", color: "var(--c-chips)" },
  infra: { label: "L2 · Infra & Power", color: "var(--c-infra)" },
  software: { label: "L3 · Software", color: "var(--c-software)" },
  apps: { label: "L4 · Applications", color: "var(--c-apps)" },
};

const FORMAT_LABELS = {
  briefing: "Briefing",
  article: "Article",
  podcast: "Podcast",
  press: "Press Release",
  filing: "SEC Filing",
};

const CAPITAL_TYPES = new Set(["Asset Manager", "Investment Bank", "Private Equity"]);

const AI_LAYER_TO_TAB = {
  "Chip Development": "chips",
  Datacenters: "infra",
  Power: "infra",
  Compute: "software",
};

const CATEGORY_TO_TAB = {
  financial: "capital",
  chip_builders: "chips",
  infrastructure: "infra",
  cloud_labs: "software",
  applications: "apps",
};

function readStorage(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value;
  } catch {
    return fallback;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage unavailable or blocked; continue without persisting.
  }
}

function loadSavedIds() {
  try {
    const parsed = JSON.parse(readStorage(STORAGE_SAVED, "[]"));
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

const HOME_QUEUE_SIZE = 12;
const HOME_MAX_PER_FIRM = 2;

const state = {
  items: [],
  generatedAt: null,
  layer: "home",
  firms: new Set(),
  formats: new Set(),
  days: "ALL",
  query: "",
  saved: loadSavedIds(),
  activeItem: null,
};

const $ = (id) => document.getElementById(id);

function classifyLayers(item) {
  const layers = [];
  const addLayer = (layer) => {
    if (layer && !layers.includes(layer)) layers.push(layer);
  };

  if (CAPITAL_TYPES.has(item.firmType)) addLayer("capital");
  else if (item.firmType === "Chip & Infra Builders") addLayer("chips");
  else if (item.firmType === "Infrastructure & Datacenters") addLayer("infra");
  else if (item.firmType === "Cloud & AI Labs") addLayer("software");
  else if (item.firmType === "Applications") addLayer("apps");
  else if (CATEGORY_TO_TAB[item.category]) addLayer(CATEGORY_TO_TAB[item.category]);

  if (Array.isArray(item.aiLayers)) {
    for (const tag of item.aiLayers) {
      addLayer(AI_LAYER_TO_TAB[tag]);
    }
  }

  return layers.length > 0 ? layers : ["capital"];
}

function primaryLayer(item) {
  return item._layers[0] || "capital";
}

function parseTimestamp(iso) {
  if (!iso) return null;
  const ts = new Date(iso).getTime();
  return Number.isNaN(ts) ? null : ts;
}

function formatDate(iso) {
  const ts = parseTimestamp(iso);
  if (ts === null) return "—";
  return new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function escapeHtml(str) {
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function safeUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ""), window.location.origin);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : "#";
  } catch {
    // Invalid or malformed external URLs fall back safely to "#"
    return "#";
  }
}

function toggleSave(id) {
  if (state.saved.has(id)) state.saved.delete(id);
  else state.saved.add(id);
  writeStorage(STORAGE_SAVED, JSON.stringify([...state.saved]));
  render();
  if (state.activeItem && state.activeItem.id === id) {
    updateDrawerSaveBtn();
  }
}

function matchesLayer(item) {
  if (state.layer === "saved") return state.saved.has(item.id);
  if (state.layer === "all") return true;
  return item._layers.includes(state.layer);
}

function matchesFormat(item) {
  if (state.layer === "saved") return true;
  if (item.contentType === "filing") return false;
  if (state.formats.size > 0) return state.formats.has(item.contentType);
  return true;
}

function matchesDateRange(item, now) {
  if (state.days === "ALL") return true;
  const ts = parseTimestamp(item.publishedAt);
  if (ts === null) return false;
  const ageDays = (now - ts) / 86400000;
  return ageDays <= Number(state.days);
}

function matchesQuery(item, q) {
  if (!q) return true;
  const hay = `${item.title} ${item.firm} ${item.series} ${item.summary || ""}`.toLowerCase();
  return hay.includes(q);
}

function sortByDateDesc(a, b) {
  const ta = parseTimestamp(a.publishedAt);
  const tb = parseTimestamp(b.publishedAt);
  if (ta === null && tb === null) return 0;
  if (ta === null) return 1;
  if (tb === null) return -1;
  return tb - ta;
}

function getHomeQueueItems() {
  const editorial = state.items
    .filter((i) => i.contentType !== "filing")
    .sort(sortByDateDesc);

  const firmCounts = new Map();
  const queue = [];
  for (const item of editorial) {
    const count = firmCounts.get(item.firm) || 0;
    if (count >= HOME_MAX_PER_FIRM) continue;
    firmCounts.set(item.firm, count + 1);
    queue.push(item);
    if (queue.length >= HOME_QUEUE_SIZE) break;
  }
  return queue;
}

function getFilingItems() {
  const q = state.query.trim().toLowerCase();
  return state.items
    .filter((i) => i.contentType === "filing" && matchesQuery(i, q))
    .sort(sortByDateDesc);
}

function getFilteredItems() {
  const now = Date.now();
  const q = state.query.trim().toLowerCase();

  return state.items
    .filter((item) => {
      if (!matchesLayer(item)) return false;
      if (state.firms.size > 0 && !state.firms.has(item.firm)) return false;
      if (!matchesFormat(item)) return false;
      if (!matchesDateRange(item, now)) return false;
      return matchesQuery(item, q);
    })
    .sort(sortByDateDesc);
}

function getCardClass(isHero, isLead) {
  if (!isHero) return "story-card";
  return isLead ? "hero-card lead" : "hero-card";
}

function renderCardHtml(item, isHero = false, isLead = false) {
  const pLayer = primaryLayer(item);
  const meta = LAYER_META[pLayer] || LAYER_META.capital;
  const isSaved = state.saved.has(item.id);
  const cls = getCardClass(isHero, isLead);
  const summary = item.summary || "No summary available. Click to read the full primary dispatch.";

  return `
    <article class="${cls} accent-${pLayer}" data-id="${escapeHtml(item.id)}">
      <div class="card-body-stack">
        <div class="card-kicker">
          <div class="kicker-left">
            <span class="layer-tag accent-${pLayer}">${meta.label}</span>
            <span class="firm-label">${escapeHtml(item.firm)}</span>
            <span class="series-label">· ${escapeHtml(item.series)}</span>
          </div>
        </div>
        <h3 class="card-title">${escapeHtml(item.title)}</h3>
        <p class="card-deck">${escapeHtml(summary)}</p>
      </div>
      <div class="card-footer">
        <span>${formatDate(item.publishedAt)}</span>
        <div class="card-actions">
          <span class="format-badge">${FORMAT_LABELS[item.contentType] || item.contentType}</span>
          <button type="button" class="save-btn${isSaved ? " saved" : ""}" data-save-id="${escapeHtml(item.id)}">
            ${isSaved ? "Saved" : "Save"}
          </button>
        </div>
      </div>
    </article>
  `;
}

const FEED_HEADINGS = {
  all: "Latest Wire",
  capital: "Capital & Research Wire",
  chips: "Layer 1 · Chips & Silicon",
  infra: "Layer 2 · Infrastructure, Datacenters & Power",
  software: "Layer 3 · Software Design, Models & Cloud",
  apps: "Layer 4 · AI Applications",
  saved: "Saved Dispatches",
};

function renderActiveFilterStrip() {
  const activeParts = [];
  if (state.firms.size > 0) activeParts.push(`Companies: ${[...state.firms].join(", ")}`);
  if (state.formats.size > 0) activeParts.push(`Formats: ${[...state.formats].map((f) => FORMAT_LABELS[f] || f).join(", ")}`);
  if (state.days !== "ALL") activeParts.push(`Last ${state.days} days`);
  if (state.query.trim()) activeParts.push(`Search: "${state.query.trim()}"`);

  const strip = $("activeStrip");
  strip.hidden = activeParts.length === 0;
  if (activeParts.length > 0) {
    $("activeStripText").textContent = activeParts.join("  •  ");
  }
}

function updateFilterBadges() {
  $("companyBadge").textContent = state.firms.size ? `(${state.firms.size})` : "";
  $("companyPickerBtn").classList.toggle("active", state.firms.size > 0);
  $("formatBadge").textContent = state.formats.size ? `(${state.formats.size})` : "";
  $("formatPickerBtn").classList.toggle("active", state.formats.size > 0);
}

function setActiveLayerPill(layer) {
  document.querySelectorAll(".layer-pill").forEach((b) => {
    b.classList.toggle("active", b.dataset.layer === layer);
  });
}

function renderHomeSection() {
  const queue = getHomeQueueItems();
  const leads = queue.slice(0, 2);
  const rest = queue.slice(2);
  const uniqueFirms = new Set(queue.map((i) => i.firm)).size;

  $("homeSub").textContent = `${queue.length} newest dispatches · ${uniqueFirms} firms · max ${HOME_MAX_PER_FIRM} per firm`;

  if (queue.length === 0) {
    $("homeLeads").innerHTML = "";
    $("homeGrid").innerHTML = `
      <div class="empty-state">
        <h3>No dispatches available</h3>
        <p>Run <code>npm run sync</code> to fetch the latest research and blogs.</p>
      </div>
    `;
    return;
  }

  $("homeLeads").innerHTML = leads.map((item) => renderCardHtml(item, true, false)).join("");
  $("homeGrid").innerHTML = rest.map((item) => renderCardHtml(item, false, false)).join("");
}

function renderFilingsSection() {
  const filings = getFilingItems();
  $("filingsCountLabel").textContent = `${filings.length} filings`;

  if (filings.length === 0) {
    $("filingsGrid").innerHTML = `
      <div class="empty-state">
        <h3>No SEC 8-K filings found</h3>
        <p>Try clearing your search query to view all tracked SEC filings.</p>
      </div>
    `;
    return;
  }

  const byFirm = new Map();
  for (const item of filings) {
    if (!byFirm.has(item.firm)) byFirm.set(item.firm, []);
    byFirm.get(item.firm).push(item);
  }

  $("filingsGrid").innerHTML = [...byFirm.entries()]
    .map(([firm, list]) => {
      const pLayer = primaryLayer(list[0]);
      const rows = list
        .map((item) => {
          const isSaved = state.saved.has(item.id);
          return `
            <div class="filing-row" data-id="${escapeHtml(item.id)}">
              <div class="filing-row-main">
                <span class="filing-date">${formatDate(item.publishedAt)}</span>
                <span class="filing-title">${escapeHtml(item.title)}</span>
              </div>
              <div class="filing-row-actions">
                <button type="button" class="save-btn${isSaved ? " saved" : ""}" data-save-id="${escapeHtml(item.id)}">
                  ${isSaved ? "Saved" : "Save"}
                </button>
                <a class="filing-link" href="${safeUrl(item.url)}" target="_blank" rel="noopener noreferrer">SEC →</a>
              </div>
            </div>
          `;
        })
        .join("");

      return `
        <section class="filing-company-card accent-${pLayer}">
          <div class="filing-company-head">
            <h3>${escapeHtml(firm)}</h3>
            <span class="layer-count">${list.length} ${list.length === 1 ? "filing" : "filings"}</span>
          </div>
          <div class="filing-rows">${rows}</div>
        </section>
      `;
    })
    .join("");
}

function renderHeroSection(filtered) {
  const heroSection = $("heroSection");
  const canShowHero = !state.query.trim() && state.layer !== "saved" && filtered.length >= 4;
  const editorial = canShowHero ? filtered.filter((i) => i.contentType !== "filing") : [];

  if (editorial.length < 3) {
    heroSection.hidden = true;
    return { rest: filtered, hasHero: false };
  }

  const heroItems = editorial.slice(0, 3);
  const heroIds = new Set(heroItems.map((i) => i.id));
  heroSection.hidden = false;
  $("heroGrid").innerHTML = `
    ${renderCardHtml(heroItems[0], true, true)}
    <div class="hero-secondary">
      ${renderCardHtml(heroItems[1], true, false)}
      ${renderCardHtml(heroItems[2], true, false)}
    </div>
  `;
  return { rest: filtered.filter((i) => !heroIds.has(i.id)), hasHero: true };
}

function renderFeedGrid(filtered, rest, hasHero) {
  $("feedHeading").textContent = FEED_HEADINGS[state.layer] || "Latest Wire";
  $("feedCountLabel").textContent = `${filtered.length} dispatches`;

  if (rest.length === 0 && !hasHero) {
    $("feedGrid").innerHTML = `
      <div class="empty-state">
        <h3>No dispatches match these filters</h3>
        <p>Try widening the date range, enabling 8-K Filings, or resetting filters.</p>
      </div>
    `;
    return;
  }
  $("feedGrid").innerHTML = rest.map((i) => renderCardHtml(i, false, false)).join("");
}

function render() {
  setActiveLayerPill(state.layer);

  const isHome = state.layer === "home";
  const isFilings = state.layer === "filings";
  $("filterControls").hidden = isHome || isFilings;

  $("homeSection").hidden = !isHome;
  $("filingsSection").hidden = !isFilings;

  if (isHome) {
    $("activeStrip").hidden = true;
    $("heroSection").hidden = true;
    $("feedSection").hidden = true;
    renderHomeSection();
    return;
  }

  if (isFilings) {
    $("activeStrip").hidden = !state.query.trim();
    if (state.query.trim()) {
      $("activeStripText").textContent = `Search: "${state.query.trim()}"`;
    }
    $("heroSection").hidden = true;
    $("feedSection").hidden = true;
    renderFilingsSection();
    return;
  }

  $("feedSection").hidden = false;
  const filtered = getFilteredItems();
  renderActiveFilterStrip();
  updateFilterBadges();
  const { rest, hasHero } = renderHeroSection(filtered);
  renderFeedGrid(filtered, rest, hasHero);
}

function openDrawer(item) {
  state.activeItem = item;
  const pLayer = primaryLayer(item);
  const drawer = $("readDrawer");
  drawer.className = `drawer accent-${pLayer}`;

  $("drawerKicker").innerHTML = item._layers
    .map((l) => {
      const m = LAYER_META[l];
      return `<span class="layer-tag accent-${l}">${m.label}</span>`;
    })
    .join("");

  $("drawerTitle").textContent = item.title;
  $("drawerMeta").innerHTML = `
    <span><strong>${escapeHtml(item.firm)}</strong></span>
    <span>•</span>
    <span>${escapeHtml(item.series)}</span>
    <span>•</span>
    <span>${formatDate(item.publishedAt)}</span>
    <span>•</span>
    <span>${FORMAT_LABELS[item.contentType] || item.contentType}</span>
  `;
  $("drawerSummary").textContent = item.summary || "No summary excerpt available for this dispatch.";
  $("drawerReadLink").href = safeUrl(item.url);
  updateDrawerSaveBtn();
  $("drawerBackdrop").hidden = false;
}

function updateDrawerSaveBtn() {
  if (!state.activeItem) return;
  const saved = state.saved.has(state.activeItem.id);
  const btn = $("drawerSaveBtn");
  btn.textContent = saved ? "Remove from Saved" : "Save Dispatch";
  btn.classList.toggle("active", saved);
}

function closeDrawer() {
  $("drawerBackdrop").hidden = true;
  state.activeItem = null;
}

function buildCompanyPopover(filterText = "") {
  const q = filterText.trim().toLowerCase();
  const groups = new Map();

  for (const item of state.items) {
    const g = item.firmType || "Other";
    if (!groups.has(g)) groups.set(g, new Map());
    const m = groups.get(g);
    m.set(item.firm, (m.get(item.firm) || 0) + 1);
  }

  let html = "";
  for (const [groupName, firmMap] of groups.entries()) {
    const entries = [...firmMap.entries()]
      .filter(([firm]) => !q || firm.toLowerCase().includes(q))
      .sort((a, b) => b[1] - a[1]);
    if (entries.length === 0) continue;

    html += `<div><div class="popover-group-title">${escapeHtml(groupName)}</div>`;
    for (const [firm, count] of entries) {
      const checked = state.firms.has(firm) ? "checked" : "";
      html += `
        <div class="popover-item">
          <label>
            <input type="checkbox" data-firm-check="${escapeHtml(firm)}" ${checked} />
            <span>${escapeHtml(firm)}</span>
          </label>
          <span class="layer-count">${count}</span>
        </div>
      `;
    }
    html += `</div>`;
  }

  $("companyList").innerHTML = html || `<div class="popover-empty">No matching companies</div>`;
  $("companySelectedText").textContent = state.firms.size ? `${state.firms.size} selected` : "All companies";
}

function buildFormatPopover() {
  const counts = {};
  for (const i of state.items) {
    if (i.contentType !== "filing") {
      counts[i.contentType] = (counts[i.contentType] || 0) + 1;
    }
  }
  $("formatList").innerHTML = Object.entries(FORMAT_LABELS)
    .filter(([key]) => key !== "filing")
    .map(([key, label]) => {
      const checked = state.formats.has(key) ? "checked" : "";
      return `
        <div class="popover-item">
          <label>
            <input type="checkbox" data-format-check="${key}" ${checked} />
            <span>${label}</span>
          </label>
          <span class="layer-count">${counts[key] || 0}</span>
        </div>
      `;
    })
    .join("");
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  writeStorage(STORAGE_THEME, theme);
  $("themeBtn").textContent = theme === "dark" ? "Light" : "Dark";
}

function bindEvents() {
  // Layer pills
  $("layerPills").addEventListener("click", (e) => {
    const btn = e.target.closest(".layer-pill");
    if (!btn) return;
    state.layer = btn.dataset.layer;
    document.querySelectorAll(".layer-pill").forEach((b) => b.classList.toggle("active", b === btn));
    render();
  });

  // Date range
  document.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.days = btn.dataset.days;
      document.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
      render();
    });
  });

  // Search
  $("searchInput").addEventListener("input", (e) => {
    state.query = e.target.value;
    $("searchClear").hidden = !state.query;
    if (state.query.trim() && state.layer === "home") {
      state.layer = "all";
    }
    render();
  });
  $("searchClear").addEventListener("click", () => {
    state.query = "";
    $("searchInput").value = "";
    $("searchClear").hidden = true;
    render();
  });

  // Browse All Wire button on Home
  $("viewAllWireBtn").addEventListener("click", () => {
    state.layer = "all";
    render();
  });

  // Popovers
  function positionPopover(panel) {
    panel.classList.remove("align-right");
    panel.style.left = "";
    const rect = panel.getBoundingClientRect();
    const pad = 12;
    if (rect.right > window.innerWidth - pad) {
      panel.classList.add("align-right");
      const flipped = panel.getBoundingClientRect();
      if (flipped.left < pad) {
        panel.classList.remove("align-right");
        panel.style.left = `${pad - rect.left}px`;
      }
    }
  }

  $("companyPickerBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    $("formatPopover").hidden = true;
    const p = $("companyPopover");
    p.hidden = !p.hidden;
    if (!p.hidden) {
      buildCompanyPopover($("companySearch").value);
      positionPopover(p);
    }
  });

  $("formatPickerBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    $("companyPopover").hidden = true;
    const p = $("formatPopover");
    p.hidden = !p.hidden;
    if (!p.hidden) {
      buildFormatPopover();
      positionPopover(p);
    }
  });

  window.addEventListener("resize", () => {
    if (!$("companyPopover").hidden) positionPopover($("companyPopover"));
    if (!$("formatPopover").hidden) positionPopover($("formatPopover"));
  });

  $("companySearch").addEventListener("input", (e) => buildCompanyPopover(e.target.value));

  $("companyList").addEventListener("change", (e) => {
    const firm = e.target.dataset.firmCheck;
    if (!firm) return;
    if (e.target.checked) state.firms.add(firm);
    else state.firms.delete(firm);
    $("companySelectedText").textContent = state.firms.size ? `${state.firms.size} selected` : "All companies";
    render();
  });

  $("formatList").addEventListener("change", (e) => {
    const fmt = e.target.dataset.formatCheck;
    if (!fmt) return;
    if (e.target.checked) state.formats.add(fmt);
    else state.formats.delete(fmt);
    render();
  });

  $("companyClearBtn").addEventListener("click", () => {
    state.firms.clear();
    buildCompanyPopover($("companySearch").value);
    render();
  });

  $("formatClearBtn").addEventListener("click", () => {
    state.formats.clear();
    buildFormatPopover();
    render();
  });

  document.addEventListener("click", (e) => {
    if (!e.target.closest(".popover-anchor")) {
      $("companyPopover").hidden = true;
      $("formatPopover").hidden = true;
    }
  });

  // Reset all
  $("resetAllBtn").addEventListener("click", () => {
    state.firms.clear();
    state.formats.clear();
    state.days = "ALL";
    state.query = "";
    $("searchInput").value = "";
    $("searchClear").hidden = true;
    document.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.days === "ALL"));
    render();
  });

  // Card clicks & Save buttons (delegated)
  document.querySelector("main").addEventListener("click", (e) => {
    if (e.target.closest("a")) return;
    const saveBtn = e.target.closest("[data-save-id]");
    if (saveBtn) {
      e.stopPropagation();
      toggleSave(saveBtn.dataset.saveId);
      return;
    }
    const card = e.target.closest("[data-id]");
    if (card) {
      const item = state.items.find((i) => i.id === card.dataset.id);
      if (item) openDrawer(item);
    }
  });

  // Drawer
  $("drawerCloseBtn").addEventListener("click", closeDrawer);
  $("drawerBackdrop").addEventListener("click", (e) => {
    if (e.target === $("drawerBackdrop")) closeDrawer();
  });
  $("drawerSaveBtn").addEventListener("click", () => {
    if (state.activeItem) toggleSave(state.activeItem.id);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeDrawer();
  });

  // Theme
  $("themeBtn").addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    applyTheme(next);
  });
}

async function init() {
  applyTheme(readStorage(STORAGE_THEME, "light"));
  bindEvents();
  try {
    const res = await fetch("./data/articles.json", { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    state.generatedAt = data.generatedAt;
    state.items = (data.items || []).map((i) => ({ ...i, _layers: classifyLayers(i) }));
    render();
  } catch {
    // Network or JSON load failure is handled gracefully via the empty-state message below.
    $("feedGrid").innerHTML = `
      <div class="empty-state">
        <h3>Could not load data/articles.json</h3>
        <p>Run <code>npm run preview</code> to serve the dashboard locally.</p>
      </div>
    `;
  }
}

await init();
