# Re:Gap frontend QA checklist

This checklist complements automated tests. It does not certify that all possible
bugs have been found.

## Automated checks

Run these commands before merging a frontend pull request:

```bash
pnpm install --frozen-lockfile
pnpm test:unit
pnpm check-types
pnpm exec turbo run build --filter=web
pnpm exec biome ci .
```

The `Re:Gap Browser Smoke` workflow also runs real Chromium checks for core
desktop/mobile flows, source records, shortlisting, experiment planning,
browser persistence, and JSON export/import.

## Manual acceptance checklist

- [ ] Check desktop layouts at 1280px, 1440px, and 1920px; no overlapping panels or clipped controls
- [ ] Check mobile layouts at 320px, 390px, and 768px; no horizontal overflow
- [ ] Verify dark/light contrast, keyboard focus rings, and reduced-motion preferences
- [ ] Orbit, zoom, reset, and keyboard-rotate the perspective research graph
- [ ] Open paper and gap nodes and follow linked evidence in both directions
- [ ] Add a paper with and without DOI/source URL; verify invalid URL/DOI rejection
- [ ] Search and sort the literature collection; confirm saved data after reload
- [ ] Create a custom gap from at least one paper; reject creation with no linked sources
- [ ] Shortlist/unshortlist a gap and confirm the shortlist-only filter
- [ ] Create an experiment, change its status, and verify persistence after reload
- [ ] Confirm deletion guards protect evidence-linked papers and active experiment gaps
- [ ] Export JSON, clear a local test record, import JSON, and confirm data restoration
- [ ] Reject malformed JSON, oversized backups, invalid URLs, and broken references
- [ ] Verify modal Tab/Shift+Tab, Escape dismissal, and focus restoration
- [ ] Verify mobile navigation and inspector overlays do not block subsequent actions

## Real-paper evidence workflow

- [ ] Find a real paper through OpenAlex and import it; check authors, year, venue, DOI and retrieval provenance
- [ ] Repeat the search and confirm the existing paper is marked Already in library, including a matching manually entered title/year
- [ ] Check empty results, short queries, network errors and provider-rate-limit messages
- [ ] Save an exact passage with page/section, interpretation and source-check flag; confirm it survives reload
- [ ] Link that passage when creating a gap and confirm it appears with its source in the gap inspector
- [ ] Review a candidate against real papers; reject a decision with no checked source passage
- [ ] Save a revision/rejection decision and confirm the visible status and history
- [ ] Edit a candidate; confirm its status resets to Needs validation and earlier reviews remain
- [ ] Check deletion safeguards for linked passages and papers referenced by review history
- [ ] Create an experiment and confirm the link back to its candidate
- [ ] Export version 2 JSON, re-import it and confirm passages, reviews and plans are intact; retain version 1 compatibility
- [ ] Export the research notebook and confirm it includes real sources, quotes, decisions and experiment plans

## Important scope

- The included example literature and research gaps are fictional fixtures.
- OpenAlex provides bibliographic metadata; neither import nor a user-checked flag independently verifies scientific claims.
- Data is saved per browser, not shared between collaborators.
- The graph has a native WebGL renderer and bounded record counts; no large-network benchmark is claimed.
- Automated and manual checks reduce risk, but cannot guarantee zero defects.
