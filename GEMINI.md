i want to create an application that tracks the researches, articels of Private Equity companies and Assets Under Managment and investment banks (blackrock, JPMorgan and Morgan stanley etc). 
- BlackROck "weekely commentry". 
-JP Morgans "Notes on the Week Ahead / Weekly Recap"
- Morgatanley "unlike Thoughts on the Market"

one thing is i want to track or know about "AI & Investments" and the progress about the AI in all the layers like infrastructure"datacenters", "chip development", "Compute", "Power". investment making by this frims       

Can we make an application to gather them all together an application to gain or know about them? if yes give me planning or strategy to develop the application.   

i want the application later to be use for free of cost. 

----------------------------------

## Work Completed So Far

- **Official-Only Data Pipeline (`scripts/sync.mjs`)**: Built a flat, zero-cost Node.js sync script (`npm run sync`) that pulls official RSS feeds, public HTML pages, and SEC EDGAR JSON for **4 Financial Institutions** (BlackRock, J.P. Morgan, Morgan Stanley, Blackstone) and **4 Chip & Infra Builders** (NVIDIA, AMD, Broadcom, Micron Technology) into `data/articles.json` and `data/sync-status.json`.
- **AI 4-Layer Tagging & SonarQube-Clean Code**: Currently tracks **125 dispatches** (**84 AI-related**, **13/19 sources OK**) tagged across **Chip Development (66)**, **Compute (31)**, **Datacenters (16)**, and **Power (12)**, with refactored low-complexity helpers (`S3776`), linear-time regexes (`S8786` / `S5843`), top-level `await`, and off-topic noise filtering.
- **Financial Wire Dashboard (`index.html`)**: Redesigned into a single-file FT / Koyfin-style wire (`Inter` + `tabular-nums`, Light/Dark toggle) with a sticky 52px top bar, above-the-fold 2-column lead wire, dense 4-column chronological rows, toggleable/clearable filters (`All / 7D / 30D`, Category, Firm, Format), explicit `Remove` / `Clear All` `localStorage` bookmarks, and a native `<dialog>` Source Health drawer linked from the footer.
- **Free AI Summaries & Daily Automation**: Added optional SHA-256-cached 2-sentence Gemini summarization (`npm run sync:ai` via `.env`) and a free daily GitHub Actions workflow (`.github/workflows/sync-research.yml`) ready for zero-cost hosting on GitHub Pages or Vercel.

----------------------------------

- **Financial Institutions (72 items | 31 AI)**: Morgan Stanley (`26`), J.P. Morgan (`26`), Blackstone (`19`), BlackRock (`1`) — *Thoughts on the Market*, *Notes on the Week Ahead*, *Weekly Market Recap*, *Weekly Commentary*, SEC EDGAR `BX` filings, and filtered *Inside Blackstone*.
- **Chip & Infra Builders (53 items | 53 AI)**: NVIDIA (`19`), AMD (`18`), Broadcom (`9`), Micron Technology (`7`) — official blogs, technical/research RSS, and AI infrastructure press releases.
- **AI 4-Layer Coverage**: Chip Development (`66`), Compute (`31`), Datacenters (`16`), Power (`12`).
- **Commands**: `npm run sync` (refresh feeds), `npm run sync:ai` (refresh + cached Gemini summaries), `npm run preview` (view dashboard locally).

----------------------------------




