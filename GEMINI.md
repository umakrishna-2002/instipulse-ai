i want to create an application that tracks the researches, articels of Private Equity companies and Assets Under Managment and investment banks (blackrock, JPMorgan and Morgan stanley etc). 
- BlackROck "weekely commentry". 
-JP Morgans "Notes on the Week Ahead / Weekly Recap"
- Morgatanley "unlike Thoughts on the Market"

one thing is i want to track or know about "AI & Investments" and the progress about the AI in all the layers like infrastructure"datacenters", "chip development", "Compute", "Power". investment making by this frims       

Can we make an application to gather them all together an application to gain or know about them? if yes give me planning or strategy to develop the application.   

i want the application later to be use for free of cost. 

----------------------------------

## Work Completed So Far

- **Official-Only Data Pipeline (`scripts/sync.mjs`)**: Zero-cost Node.js ESM sync script (`npm run sync`) pulling official RSS feeds, public HTML pages, and SEC EDGAR JSON into `data/articles.json` and `data/sync-status.json`. Currently tracks **336 dispatches** (**280 AI-related**, **39/48 sources OK**) across **30 active firms** in **5 AI Economy sectors**.
- **AI 4-Layer Tagging & Quality Guardrails**: Tags dispatches across **Compute (118)**, **Chip Development (101)**, **Datacenters (92)**, and **Power (21)** with SonarQube-clean helpers, linear-time regexes, off-topic noise filtering, and automated unit tests (`npm test` via `tests/sync.test.mjs`).
- **Modular Financial Wire Dashboard (`index.html`, `styles.css`, `app.js`)**: Separated into clean HTML/CSS/JS files with Light/Dark theme toggle, dynamic firm & sector filtering (derived from synced data), AI layer filtering & sorting, `All / 7D / 30D` timeframes, `localStorage` bookmarks (`Remove` / `Clear All`), and a native `<dialog>` Source Health drawer.
- **Free AI Summaries & Twice-Daily Automation**: Optional SHA-256-cached 2-sentence Gemini summarization (`npm run sync:ai` via `.env`) and a free GitHub Actions workflow (`.github/workflows/sync-research.yml`) running **twice daily** (`06:23 UTC` & `18:23 UTC`) with a test + health guard (`>= 20` items) before committing data updates.

----------------------------------

## Current 5-Sector Coverage (30 Active Firms | 336 Items | 280 AI)

- **Capital / Financial Institutions (`financial` — 50 items | 32 AI)**: Morgan Stanley, J.P. Morgan, Blackstone, BlackRock, Fidelity.
- **Chip Builders (`chip_builders` — 71 items | 71 AI)**: NVIDIA, AMD, Broadcom, Micron Technology, Marvell Technology, Intel, Arm.
- **Infrastructure (`infrastructure` — 72 items | 72 AI)**: Google Cloud, Oracle, Microsoft Azure, Equinix, Digital Realty, Vertiv, Constellation Energy.
- **Cloud & AI Labs (`cloud_labs` — 117 items | 90 AI)**: Meta, AWS, OpenAI, Databricks, Hugging Face, Google, Google DeepMind, Microsoft.
- **Applications (`applications` — 26 items | 15 AI)**: Salesforce, GitHub, Palantir.

## Commands

- `npm run sync` — Refresh official feeds into `data/articles.json` and `data/sync-status.json`
- `npm run sync:ai` — Refresh feeds + generate cached Gemini summaries
- `npm test` — Run Node built-in unit tests (`tests/sync.test.mjs`)
- `npm run preview` — Serve the dashboard locally (`npx serve .`)

----------------------------------




