# Re:Gap

**An evidence-first workspace for finding a research gap you can defend.** Papers, quoted passages, candidate gaps, experiments and their results stay linked, so every claim traces back to the page it came from.

**Live demo:** [regap-chi.vercel.app](https://regap-chi.vercel.app) · **Repository:** [github.com/regap-team/regap](https://github.com/regap-team/regap)

[![Re:Gap CI](https://github.com/regap-team/regap/actions/workflows/ci.yml/badge.svg)](https://github.com/regap-team/regap/actions/workflows/ci.yml) [![Re:Gap Browser Smoke](https://github.com/regap-team/regap/actions/workflows/browser-smoke.yml/badge.svg)](https://github.com/regap-team/regap/actions/workflows/browser-smoke.yml)

![The Re:Gap overview of the case study: the research question, its evidence trail and the key finding](docs/screenshots/journal-redesign/2-overview-light.png)

> **Scope:** Re:Gap supports real scholarly search/import and a human-reviewed evidence workflow. Bundled examples are fictional, labeled and hidden by default (use **Show sample data** to bring them back). Metadata retrieval does not verify scientific claims; source passages and gap decisions need human review. Records stay in this browser unless you export them or turn on optional team sync. PDFs are read in the browser. Optional AI gap suggestions only cite passages you saved, and you confirm every gap yourself.

## The case study

Open the live demo and choose **Open the case study**. It loads one complete research thread, built in Re:Gap from the literature to the experiment:

- **Question.** Do Grad-CAM explanations stay plausible under FGSM attacks on 32×32 images?
- **Evidence.** Two papers, Abdukhamidov et al. (IEEE TDSC, 2024) and Chakraborty et al. (CVPR Workshops, 2022), with 12 passages checked against their PDFs.
- **Review.** Chakraborty et al. already show that FGSM shifts Grad-CAM on face recognition, so the gap was narrowed to low-resolution inputs judged against unrelated image pairs, and retained.
- **Experiment.** ResNet-18 on a class-balanced 1,000-image CIFAR-10 subset, FGSM at ε = 1/255 to 8/255, Grad-CAM on layer 4. Code, data checks and full results are in [experiments/fgsm-gradcam](experiments/fgsm-gradcam/README.md).
- **Finding.** At ε = 1/255, FGSM already drops accuracy from 89.1% to 55.2%, yet about a third of the fooled images keep a heatmap with SSIM ≥ 0.8 to the clean one. Unrelated image pairs reach a mean SSIM of 0.674, so on 32×32 inputs Grad-CAM's coarse maps cannot tell an attacked image from a clean one.

![Original vs. perturbed: FGSM at ε = 2/255 moves the label from dog to cat while the Grad-CAM heatmap keeps an SSIM of 0.97](docs/screenshots/journal-redesign/4-original-vs-perturbed-light.png)

## Quick start

```bash
git clone https://github.com/regap-team/regap.git
cd regap
corepack enable
pnpm install --frozen-lockfile
pnpm --filter web dev
```

Open **http://localhost:3000** and choose **Open the case study** to load a complete example: two real papers with source-checked passages, a reviewed candidate gap with its review history, and four FGSM experiments with complete run setups and 80 recorded results, each with its input image and heatmap. The same file is `experiments/fgsm-gradcam/results/regap/regap-demo-workspace.json`; **Import backup** in the sidebar loads it into a workspace that already has records (choose **Merge** to keep them).

Everything works offline in the browser. A few optional server settings turn on the shared features:

| Variable | Turns on | Where to get it |
| --- | --- | --- |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Accounts and team workspaces | Vercel → Storage → Upstash for Redis (free); the `UPSTASH_REDIS_REST_*` names also work |
| `REGAP_SESSION_SECRET` | Sign-in sessions (needed with the above) | Any random string of 32+ characters, e.g. `openssl rand -base64 32` |
| `GEMINI_API_KEY` | **Suggest with AI** in the gap explorer, free | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) → Create API key (free tier, no card) |
| `OPENALEX_API_KEY` | Higher OpenAlex search allowance | Optional, see below |

Copy `apps/web/.env.example` to `apps/web/.env.local` to set them locally, or add them in Vercel. To try team sync locally without a database, run `REGAP_DEV_MEMORY_STORE=1 pnpm --filter web dev`.

## What works

- **Overview:** For the candidate gap you are working on: the research question and its review status, the run setup, the trail from papers and passages to experiments and results, the key finding with a chart across perturbation budgets, and the clearest original-vs-perturbed example. Below it, a draggable, zoomable **3D-projected research map**; clicking a paper or gap node opens its evidence in the source inspector. A first visit opens on a welcome screen with the case study one click away.
- **Paper library:** Search and sort, add custom papers (title, authors, year, venue, notes, optional DOI/source URL), inspect papers, open manually supplied source links, and delete manually added records.
- **Scholarly search/import:** Use **Find papers** to search OpenAlex by topic or title, with automatic Crossref fallback when OpenAlex is rate-limited or unavailable. Import source metadata with provider IDs and retrieval timestamps. DOI, URL and normalized-title checks prevent duplicate imports, including matches to manually entered papers. Missing abstracts and venues stay explicitly unavailable. Search handles loading, failure, timeout and empty results.
- **Evidence capture:** On a real paper's inspector, use **Add source evidence** to save an exact quote, page/section, type, interpretation and a source-check flag. Limitation entries update the paper's displayed limitation. Select these passages when creating or editing a candidate gap.
- **Coverage matrix:** Shows which combinations of methods the papers in your library have already tested, for example attacks × explainers or models × datasets. Each saved Method or Result passage is tagged with the attacks, explainers, models, datasets, threat models, modalities and metrics it names, and your experiments are tagged from their title, hypothesis and logged attacks. Claims and limitations are left out because they often name what a paper did not test. A filled cell opens the quotes behind it with the matched names highlighted. An empty cell is a candidate gap: **Draft a candidate gap** prefills the gap form with the papers and passages that cover each half. **Your own terms** adds names the built-in list misses (kept in this browser). Downloads: the matrix as LaTeX (its `\cite` keys match the library's BibTeX export) or CSV, and a related-work comparison table (booktabs and tabularx) with your experiments as "This work".
- **Gap review:** Search related work, select reviewed papers and record a retain/revise/reject decision with reasoning and uncertainty. A decision requires at least one source-checked passage on a reviewed paper. Review history is preserved; editing a candidate resets its current review status. Rejected candidates cannot be newly shortlisted or used for new experiment plans until revised/reviewed.
- **Research notebook:** Export real paper records, passages, gap review history and linked experiment plans as Markdown using **Export research notebook**. Fictional seed records are excluded.
- **Gap explorer:** Create your own candidate research questions, link them to papers, inspect evidence, shortlist ideas, delete your own candidates, and create experiments from them. Custom gaps are saved locally. The graph prioritizes papers linked to the visible gaps.
- **Experiment planning:** Save hypotheses, baselines, and success metrics; track status as planned, in progress, or completed; delete plans.
- **Result comparison:** On any experiment, **Record result** logs one sample's original vs. adversarially perturbed outcome (attack, ε, predicted label, confidence, an optional Grad-CAM heatmap image and an optional heatmap similarity score). Results appear in a side-by-side panel with per-experiment totals: how often the prediction changed, mean confidence shift and mean similarity. When a result carries the input itself (`image`, as `experiments/fgsm-gradcam` writes), the panel shows each input beside its heatmap. Heatmaps are downscaled to 256 px in the browser so they fit in local storage.
- **PDF reader:** On a real paper, **Open PDF reader** loads a PDF you own (kept in this browser's IndexedDB; uploaded only when you use team sync, see below). Select text on the page to save it as a source-checked passage with the page number filled in, set the printed number of the first PDF page so citations use journal page numbers, and use **Check saved quotes** to confirm each saved passage appears in the PDF word for word.
- **Search and filters:** The top search lists matching papers, passages, gaps and experiments as you type (arrow keys and Enter to open one). The library, gap explorer and trace view each have filters, for example papers with unchecked passages, gaps that still need evidence, or incomplete trace chains.
- **BibTeX and trace report:** **BibTeX** in the library downloads `regap-references.bib` for your real papers. **Print report** in the trace view opens a printable traceability report (paper → passage → gap → experiment → results) that can be saved as PDF.
- **Merge on import:** **Import backup** asks whether to merge the backup into the current workspace (records are combined by ID and nothing is deleted) or replace it.
- **Team sync (optional):** When the deployment has a database configured, teammates can create accounts, create or join a team with a join code, and sync a shared team workspace. Sync merges both sides and never deletes records. Without the database the app works exactly as before, offline and local-first.
- **Shared PDFs:** With a team linked, attaching a PDF in the reader shares it with the team, and opening a paper whose PDF a teammate attached downloads their copy. **Sync now** also sends and fetches PDFs for every paper in the workspace. When copies differ, the one attached (or renumbered) most recently wins, and the reader offers a teammate's newer copy. PDFs are stored in 3 MB chunks named by their SHA-256 (checked on upload, so only changed chunks are sent and interrupted uploads resume), and each download is checked against the file's checksum. Limits: 30 MB per shared PDF (larger ones stay local) and 150 MB per team. Removing a PDF in the reader removes it from that browser only.
- **AI gap suggestions:** **Suggest gaps** in the gap explorer reads the passages saved on your papers and proposes candidate gaps. Every suggestion cites your own saved quotes (suggestions citing anything else are dropped), and nothing is saved until you open it in the normal gap form, edit it and create it. With `GEMINI_API_KEY` (free) set on the server it uses Google Gemini; without a key it falls back to offline keyword matching (shared limitations across papers, explicit open problems and testable assumptions).
- **Traceability graph:** The trace view opens as a zoomable node map of papers → quoted evidence → gaps → experiments, at a readable zoom centred on the first gap, with each paper placed beside its own passages and column headers that stay in view. Click a gap to light up its chain (click a passage or paper to see just its path), drag to pan, scroll or pinch to zoom, **Fit** to see the whole map, and open any node in the inspector. **Cards** switches back to the column layout.
- **AI evidence check:** **Check with AI** in a gap's inspector asks the AI model whether each linked quote supports the gap, is weak support, or contradicts it, with a one-line reason. Verdicts appear as badges on evidence cards and as coloured links in the graph, are saved with the gap (and in exports), and are marked outdated when the gap wording or quote changes. Without an AI key, or if the AI call fails, it falls back to offline keyword matching and says so.
- **Related papers:** **Find related papers** on a paper follows its citations through OpenAlex: what it cites, what cites it and similar work, ranked by citation count, each importable in one click. Without OpenAlex it falls back to the Crossref reference list when the paper has a DOI.
- **Import experiment runs:** **Import runs** in Experiments reads the files an experiment script writes (the `results-*.json` files from `experiments/fgsm-gradcam`, or any CSV with one row per sample; a template is included) and creates one experiment per attack and ε. Re-importing the same files only adds new samples. **Import results** on an experiment also accepts several JSON or CSV files at once.
- **Reproducibility card:** Every experiment has a **Run setup** card with what a reader needs to repeat the run: dataset, subset and its hash, model and checkpoint SHA-256, attack and ε, explainer and control, seed, code commit, command, software and hardware. **Fill from metrics.json** reads the `setup` block an experiment script writes (as `experiments/fgsm-gradcam` does) and takes ε from the experiment's logged results. A completeness score names what is still missing. **Copy as Markdown** gives a table for a README and **Copy as LaTeX** a booktabs table for a paper's appendix. The setup is kept in the experiment's version history, in backups and team sync, and in the research notebook and printed trace report.
- **Paper kit (LaTeX):** **Open in Overleaf** or **Download .zip** in a candidate gap's inspector turns the gap into a LaTeX project that compiles as is: related work with every linked passage quoted verbatim and cited with its page (`\cite[p.~3963]{key}`), the gap as recorded with its review history, the comparison table, a results table, the reproducibility appendix and a BibTeX file that works with any bibliography style. It is a scaffold built only from your own records and quotations, not generated prose.
- **Team review:** Candidate gaps have a discussion thread with comments, **Approve** and **Request changes**. Approvals apply to the current wording and clear when the gap is edited. Threads sync with the team workspace.
- **Version history:** Every edit to a gap or experiment plan (including status changes and imported results) is saved as a version with author and time. Compare any version with the one before it and restore an older one; restoring keeps the newer versions in the history.
- **Usability:** Dark/light theme, responsive navigation, an address for every page (`#library`, `#experiments`, …) so refresh, Back and shared links keep your place, keyboard search (**⌘/Ctrl + K** or **/**), draggable graph with keyboard rotation (arrow keys while a graph control is focused), reduced-motion support, and validated JSON export/import of locally stored user data. An axe-core WCAG 2 A/AA scan of all six pages reports no violations in either theme.
- **Design:** An academic "Journal" look: Newsreader (SIL Open Font License) for titles, findings and quotations, Geist for the interface, a green accent in both themes with rust for the attack, and figures numbered like a paper. Screenshots are in [docs/screenshots/journal-redesign](docs/screenshots/journal-redesign).

All interactive state is stored in browser `localStorage` (per browser/device) first. Team sync, when configured, copies it to a shared team workspace on the server on request. Exported JSON can be re-imported using **Import backup**. Import validates the version and linked records, then asks whether to merge or replace. It includes custom papers, custom candidate gaps, shortlists, and experiment plans.

The graph uses native WebGL with a fallback, displaying up to **16 gaps, 28 papers and 12 experiments** at once. The full collection remains accessible in the library and gap explorer. These limits do not establish large-network performance.

### Complete the evidence workflow

1. **Find papers** → search a title/topic → import a real paper. Search providers send metadata, not an assessment of the paper's claims.
	You can also type a topic in the top search field and press **Enter** or select its search icon. This opens scholarly search and runs the query. Typing alone filters saved records in the current collection.
2. Open the paper in **Paper library**, follow its original source, then **Add source evidence**. Paste an exact passage and its page/section; mark it checked only after reading the source. Save the passages that say which attacks, models or datasets the paper used as **Method** or **Result**: the **Coverage matrix** builds on them and shows which combinations are still open.
3. In **Gap explorer**, create a candidate, select its papers and supporting passages, and state what needs checking next.
4. Open the candidate's **Challenge and review** section. Search related work, import additional papers if needed, capture relevant evidence and record which sources were reviewed. Save the decision and explain uncertainty. Recording a query alone does not certify an exhaustive search.
5. If revision is needed, **Edit candidate gap**, update the question and supporting passages, then review it again. Older decisions remain in the history.
6. **Plan an experiment** with a hypothesis, baseline and metric. Plans do not imply experiments were conducted.
7. Export a **research notebook** for inspection and **workspace JSON** for restoration.

Workspace exports now use version 3, which adds experiment results (with heatmaps embedded as data URLs). Version 1 and 2 backups remain accepted. Existing browser storage keys are retained so manual entries survive the upgrade. Imports check references to papers and passages. Deletion guards preserve evidence linked to candidates and papers used in review history.

### Scholarly API configuration

The Next.js `GET /api/papers?q=...` route calls OpenAlex and automatically falls back to the public Crossref works API on provider failures, including rate limiting. Each request is bounded; a legitimate empty result is returned without changing providers. Results show their actual provider, DOI/source links and retrieval timestamp. Neither provider fabricates missing abstracts or limitations. Crossref fallback needs no account or key, but both services have usage limits.

Optionally copy `apps/web/.env.example` to `apps/web/.env.local` and set `OPENALEX_API_KEY` to raise OpenAlex's available allowance. On Vercel, add the key as a server environment variable and redeploy. The key stays server-side; restart the dev server after changing it. Search terms may be sent to OpenAlex and Crossref. See [OpenAlex authentication](https://help.openalex.org/api/authentication/) and [Crossref access](https://www.crossref.org/documentation/retrieve-metadata/rest-api/access-and-authentication/).

### Run locally

Requires **Node.js 24+** and **pnpm 11.25.0**.

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm --filter web dev
```

Visit **http://localhost:3000**.

### Check before merging

```bash
pnpm exec biome ci .
pnpm check-types
pnpm exec turbo run build --filter=web
```

Pull requests to `main` run these checks in GitHub Actions. The branch also runs Chromium-based desktop/mobile smoke checks of core user journeys.

Run the data regression tests directly with:

```bash
pnpm test:unit
```

### Team sync configuration

Team sync needs a Redis database reachable over REST (Upstash) and a session secret. Without them `/api/cloud/status` reports `configured: false` and the app stays local-only.

1. In Vercel, open the project → **Storage** → **Create Database** → **Upstash for Redis** (free plan) and connect it to this project. Vercel adds `KV_REST_API_URL` and `KV_REST_API_TOKEN` (the `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` names also work).
2. Add `REGAP_SESSION_SECRET`, a random value of at least 32 characters (for example the output of `openssl rand -base64 32`), for Production and Preview.
3. Redeploy.

Passwords are hashed with scrypt, sessions use a signed httpOnly cookie, and write requests must come from the same site. A team workspace is limited to about 4 MB, so large Grad-CAM image sets may need to stay local. Shared PDFs are stored separately (up to 150 MB per team); the free Upstash plan holds 256 MB in total, so raise `MAX_TEAM_PDF_BYTES` in `apps/web/lib/shared-pdfs.ts` only on a larger plan. To try sync locally without a database run `REGAP_DEV_MEMORY_STORE=1 pnpm --filter web dev` (data is lost when the server stops; never used in production).

### AI suggestions configuration

Add `GEMINI_API_KEY` as a server environment variable (Vercel → Project → Settings → Environment Variables, then redeploy) to turn on **Suggest with AI** and **Check with AI**. They use Google Gemini on its free tier. Get a key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey). The default model is `gemini-3.5-flash`; set `GEMINI_MODEL` to use another (for example `gemini-3.1-flash-lite` for a larger free quota). Google may use free-tier requests to improve its products, so only use it with passages you are happy to share.

Only the saved passages you ask about are sent, requests are rate-limited per visitor, suggestions that cite anything other than your saved quotes are dropped, and the key never reaches the browser. Without a key the button is disabled and keyword suggestions still work offline.

## Deploy on your own domain

The app has no hardcoded hostnames.

1. Import `regap-team/regap` in [Vercel](https://vercel.com/new) and set **Root Directory** to `apps/web` (framework: Next.js; pnpm and Turbo are detected).
2. Optionally add the server environment variables from [Quick start](#quick-start) (team sync, AI suggestions, OpenAlex), then deploy.
3. For a custom domain, add it under **Project → Settings → Domains**, create the DNS records Vercel shows, set `NEXT_PUBLIC_SITE_URL=https://your-domain` and redeploy.

Any Node.js 24 host also works: `pnpm install --frozen-lockfile && pnpm exec turbo run build --filter=web && pnpm --filter web start`. Security headers are set in `apps/web/next.config.js`. Records stay in each visitor's browser unless team sync is configured and used.

## Repository structure

```text
apps/web/
  app/
    layout.tsx              Fonts, metadata, and styles
    page.tsx                App entry point
    icon.png                Site icon (apple-icon.png for iOS)
    opengraph-image.png     Link preview image
    workspace.css           Research workspace design system
    globals.css             Tailwind and base tokens
  components/
    immersive-workspace.tsx Main flows, navigation, inspector, forms
    atlas-overview.tsx      Research map (knowledge graph) on the overview
    case-study-overview.tsx Welcome screen and research-question overview
    research-graph.tsx      Interactive perspective graph
    coverage-matrix.tsx     Coverage matrix and related-work comparison
    experiment-results.tsx  Original vs. perturbed results with input images
    experiment-series.tsx   Results compared across runs
    experiment-setup.tsx    Reproducibility (run setup) card
    trace-graph.tsx         Traceability node map
    add-gap-dialog.tsx      Evidence-linked custom gap creation
    pdf-reader.tsx          PDF reader with highlight-to-evidence
    gap-discussion.tsx      Team comments and approvals on gaps
    version-history.tsx     Compare and restore saved versions
    gap-suggestions-dialog.tsx  AI and offline gap suggestions
    related-papers-dialog.tsx   Citation-based reading suggestions
    import-runs-dialog.tsx  Experiments from script results files
    team-sync-dialog.tsx    Accounts, teams and workspace sync
    research-workspace.tsx  Original prototype, kept for reference
  lib/
    demo-data.ts            Fictional research examples
    case-study.ts           Case-study summary, budget sweep and example pair
    views.ts                Page addresses (#library, #experiments, ...)
    research-data.ts        Runtime validation and source links
    research-data.test.mjs  Data/backup integrity regression tests
    coverage.ts             Coverage matrix from saved passages
    workspace-merge.ts      Merge-on-import and sync merge rules
    version-history.ts      Versions, comments and approvals
    results-import.ts       JSON/CSV experiment results parsing
    related-papers.ts       OpenAlex/Crossref citation graph
    gap-suggestions.ts      Suggestion grounding and offline matcher
    cloud/                  Accounts, teams and storage (server)
  app/api/                  Paper search, related papers, AI, cloud routes
  public/case-study/        The case study opened from the welcome screen
  hooks/
    use-persistent-state.ts Browser state persistence and validation
    use-modal-focus.ts      Dialog keyboard focus management
experiments/fgsm-gradcam/   FGSM x Grad-CAM experiment: code, data checks, results
scripts/
  smoke-ui.mjs              Chromium end-to-end smoke tests
docs/
  FRONTEND_QA.md            Manual acceptance checklist
  screenshots/              Screenshots of each feature
  brand/                    Re:Gap icon source
packages/                   Shared UI and monorepo configuration
.github/workflows/
  ci.yml                    Typecheck, unit tests, build, Biome
  browser-smoke.yml         Desktop/mobile browser smoke checks
```

## Team development and safe deployments

Use feature branches and pull requests for review. Keep `main` stable and record actual contributions and validation results.

1. Implement changes on `feat/*`, not directly on `main`.
2. Run the unit tests, strict TypeScript checks, production build, and Biome lint/format checks.
3. Open or update a pull request targeting `main`, and wait for **Re:Gap CI** and **Re:Gap Browser Smoke** to pass on the **latest commit**.
4. Check the **latest** Vercel preview deployment. Do not infer the current state from red historical runs on old commits.
5. Merge the tested pull request. GitHub Actions checks both workflows again on `main`; verify that Vercel marks the new production deployment Ready and that the public domain serves the updated site.
6. When production fails, use that deployment's own build logs, commit SHA, root-directory configuration, and environment settings to identify the cause before making another change.

For a manual release check, see [the acceptance checklist](docs/FRONTEND_QA.md). GitHub CI and Vercel preview success reduce deployment risk; they do not prove zero remaining bugs.

## Next milestones

1. Evaluate the core workflow on 10–20 real papers with manually checked evidence and known counterexamples.
2. Add team roles and live updates on top of the shared team workspace.
3. Evaluate the AI gap suggestions against gaps reviewers confirmed or rejected, and measure how often they hold up.
4. Build novelty-check workflows that actively search for contradicting related work, with confidence justified by sources.
5. Extend unit and end-to-end coverage (accessibility audits, team sync in CI) before a production launch.

**Research safeguard:** An inferred research gap is a *hypothesis* until verified through a literature review. Re:Gap must not label generated claims as proven novelty.
