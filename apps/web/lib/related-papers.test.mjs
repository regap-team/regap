import assert from "node:assert/strict";
import test from "node:test";

import { findRelatedPapers, seedFromPaper } from "./related-papers.ts";
import { isPaperList } from "./research-data.ts";

const work = (n, cites = 0) => ({
	id: `https://openalex.org/W${n}`,
	display_name: `Paper ${n}`,
	publication_year: 2020,
	authorships: [{ author: { display_name: "A. Author" } }],
	primary_location: { source: { display_name: "Venue" } },
	cited_by_count: cites,
});

function jsonResponse(body, status = 200) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json" },
	});
}

test("seeds prefer the OpenAlex ID, then DOI, then title", () => {
	assert.deepEqual(
		seedFromPaper({
			title: "T",
			doi: "https://doi.org/10.1000/ABC",
			provenance: {
				provider: "OpenAlex",
				sourceId: "https://openalex.org/W42",
				retrievedAt: "2026-01-01T00:00:00Z",
			},
		}),
		{ openAlexId: "W42", doi: "10.1000/abc", title: "T" },
	);
});

test("OpenAlex graph returns references, citing and similar papers ranked by citations", async () => {
	const calls = [];
	const fetcher = async (url) => {
		const u = new URL(url);
		calls.push(u.pathname + u.search);
		if (
			u.pathname === "/works/doi:10.1000%2Fabc" ||
			u.pathname === "/works/doi:10.1000/abc"
		)
			return jsonResponse({
				id: "https://openalex.org/W1",
				referenced_works: [
					"https://openalex.org/W2",
					"https://openalex.org/W3",
				],
				related_works: ["https://openalex.org/W9"],
				cited_by_count: 7,
			});
		const filter = u.searchParams.get("filter") ?? "";
		if (filter.startsWith("cites:W1"))
			return jsonResponse({ results: [work(5, 3), work(6, 40)] });
		if (filter === "openalex:W2|W3")
			return jsonResponse({ results: [work(2, 1), work(3, 99)] });
		if (filter === "openalex:W9")
			return jsonResponse({ results: [work(9, 0)] });
		return jsonResponse({}, 404);
	};
	const related = await findRelatedPapers({ doi: "10.1000/abc" }, fetcher);
	assert.equal(related.provider, "OpenAlex");
	assert.deepEqual(
		related.references.map((paper) => paper.title),
		["Paper 3", "Paper 2"],
	);
	assert.deepEqual(
		related.citedBy.map((paper) => paper.citedByCount),
		[40, 3],
	);
	assert.equal(related.similar.length, 1);
	assert.equal(related.referenceCount, 2);
	assert.equal(related.citedByCount, 7);
	assert.ok(isPaperList(related.references));
});

test("falls back to Crossref references when OpenAlex fails", async () => {
	const fetcher = async (url) => {
		const u = new URL(url);
		if (u.hostname === "api.openalex.org") return jsonResponse({}, 503);
		if (u.pathname.startsWith("/works/10.1000"))
			return jsonResponse({
				message: {
					"is-referenced-by-count": 12,
					reference: [{ DOI: "10.2000/x" }, { key: "no-doi" }],
				},
			});
		return jsonResponse({
			message: {
				items: [
					{
						DOI: "10.2000/x",
						title: ["Referenced work"],
						author: [{ given: "B", family: "Writer" }],
						published: { "date-parts": [[2019]] },
						"container-title": ["Journal"],
						URL: "https://doi.org/10.2000/x",
						"is-referenced-by-count": 5,
					},
				],
			},
		});
	};
	const related = await findRelatedPapers(
		{ doi: "10.1000/abc", title: "T" },
		fetcher,
	);
	assert.equal(related.provider, "Crossref");
	assert.equal(related.references.length, 1);
	assert.equal(related.references[0].citedByCount, 5);
	assert.equal(related.citedByCount, 12);
});

test("a title-only seed must match the found record", async () => {
	const fetcher = async () =>
		jsonResponse({
			results: [{ id: "https://openalex.org/W5", display_name: "Different" }],
		});
	await assert.rejects(
		findRelatedPapers({ title: "My paper" }, fetcher),
		/no record of this paper/,
	);
});
