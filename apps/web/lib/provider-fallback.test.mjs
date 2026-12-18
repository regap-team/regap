import assert from "node:assert/strict";
import test from "node:test";
import {
	normalizeCrossrefWork,
	searchScholarlyPapers,
} from "./scholarly-search.ts";

const retrievedAt = "2026-12-03T00:00:00.000Z";
const crossrefWork = {
	DOI: "10.18653/V1/2024.Findings-EMNLP.60",
	title: ["LLM-A*: Path planning"],
	author: [{ given: "Silin", family: "Meng" }],
	published: { "date-parts": [[2024, 11]] },
	"container-title": ["Findings of EMNLP"],
	abstract:
		"<jats:p>Planning &amp; search <jats:italic>efficiency</jats:italic>.</jats:p>",
};
const fallbackResponse = () =>
	Response.json({
		status: "ok",
		message: { items: [crossrefWork, crossrefWork, { bad: true }] },
	});

test("Crossref normalization preserves true provenance and strips abstract markup", () => {
	const paper = normalizeCrossrefWork(crossrefWork, retrievedAt);
	assert.equal(paper.provenance.provider, "Crossref");
	assert.equal(
		paper.provenance.sourceId,
		"https://doi.org/10.18653/v1/2024.findings-emnlp.60",
	);
	assert.equal(paper.provenance.retrievedAt, retrievedAt);
	assert.equal(paper.doi, "10.18653/v1/2024.findings-emnlp.60");
	assert.equal(paper.summary, "Planning & search efficiency .");
	assert.equal(paper.authors, "Silin Meng");
	assert.match(paper.limitation, /Not yet assessed/);
	assert.equal(paper.id, normalizeCrossrefWork(crossrefWork, retrievedAt).id);
	assert.ok(paper.id.length <= 150);
});

test("Crossref accepts partial metadata without inventing authors, venue or abstract", () => {
	const paper = normalizeCrossrefWork(
		{
			...crossrefWork,
			author: null,
			"container-title": [],
			abstract: null,
			published: null,
			issued: { "date-parts": [[2024]] },
		},
		retrievedAt,
	);
	assert.equal(paper.authors, "Authors not supplied");
	assert.equal(paper.venue, "Venue not supplied");
	assert.match(paper.summary, /Abstract not supplied by Crossref/);
	assert.equal(
		normalizeCrossrefWork(
			{ ...crossrefWork, DOI: "javascript:bad" },
			retrievedAt,
		),
		null,
	);
	assert.equal(
		normalizeCrossrefWork({ ...crossrefWork, published: {} }, retrievedAt),
		null,
	);
	assert.equal(
		normalizeCrossrefWork({ ...crossrefWork, title: [] }, retrievedAt),
		null,
	);
	const long = normalizeCrossrefWork(
		{ ...crossrefWork, DOI: `10.1234/${"a".repeat(250)}` },
		retrievedAt,
	);
	assert.ok(long.id.length <= 150);
});

test("OpenAlex rate limit uses Crossref and keeps one normalized record per paper", async () => {
	const requests = [];
	const papers = await searchScholarlyPapers(
		"LLM-A* planning",
		async (url, options) => {
			requests.push({ url, options });
			return url.hostname === "api.openalex.org"
				? new Response("rate limited", { status: 429 })
				: fallbackResponse();
		},
	);
	assert.equal(requests.length, 2);
	assert.equal(requests[0].url.hostname, "api.openalex.org");
	assert.equal(requests[1].url.hostname, "api.crossref.org");
	assert.equal(
		requests[1].url.searchParams.get("query.bibliographic"),
		"LLM-A planning",
	);
	assert.equal(requests[1].url.searchParams.get("rows"), "10");
	assert.equal(papers.length, 1);
	assert.equal(papers[0].provenance.provider, "Crossref");
	assert.ok(
		requests.every(({ options }) => options.signal instanceof AbortSignal),
	);
	assert.equal(requests[1].options.headers.Authorization, undefined);
});

test("valid empty OpenAlex result does not invoke an unrelated fallback", async () => {
	let count = 0;
	assert.deepEqual(
		await searchScholarlyPapers("obscure topic", async () => {
			count++;
			return Response.json({ results: [] });
		}),
		[],
	);
	assert.equal(count, 1);
});

test("OpenAlex timeout or malformed response falls back to Crossref", async () => {
	for (const failure of ["timeout", "malformed", "network"]) {
		const papers = await searchScholarlyPapers("path planning", async (url) => {
			if (url.hostname === "api.crossref.org") return fallbackResponse();
			if (failure === "timeout")
				throw new DOMException("Timed out", "TimeoutError");
			if (failure === "network") throw new TypeError("fetch failed");
			return new Response("<html>Provider failure</html>", {
				headers: { "Content-Type": "text/html" },
			});
		});
		assert.equal(papers[0].provenance.provider, "Crossref");
	}
});

test("a stalled primary request reaches its deadline and proceeds to the fallback", async () => {
	let count = 0;
	const papers = await searchScholarlyPapers(
		"path planning",
		async (url, options) => {
			count++;
			if (url.hostname === "api.crossref.org") return fallbackResponse();
			return new Promise((_, reject) => {
				const failIfNotAborted = setTimeout(
					() => reject(new Error("Request was not aborted")),
					500,
				);
				options.signal.addEventListener(
					"abort",
					() => {
						clearTimeout(failIfNotAborted);
						reject(options.signal.reason);
					},
					{ once: true },
				);
			});
		},
		10,
	);
	assert.equal(count, 2);
	assert.equal(papers[0].provenance.provider, "Crossref");
});

test("both providers failing returns an actionable error instead of fictional papers", async () => {
	await assert.rejects(
		searchScholarlyPapers(
			"planning",
			async () => new Response("limit", { status: 429 }),
		),
		/OpenAlex.*limit.*Crossref.*limit/,
	);
	let count = 0;
	await assert.rejects(
		searchScholarlyPapers("***", async () => {
			count++;
			return fallbackResponse();
		}),
		/3 and 300/,
	);
	assert.equal(count, 0);
});

test("an exact title match comes first when search falls back to Crossref", async () => {
	const title =
		"Hardening Interpretable Deep Learning Systems: Investigating Adversarial Threats and Defenses";
	const item = (index, itemTitle) => ({
		...crossrefWork,
		DOI: `10.1109/example.${index}`,
		title: [itemTitle],
	});
	// The order Crossref's relevance ranking returned on Dec 4: the paper itself was 5th.
	const items = [
		item(
			1,
			"Interpretable Deep Learning: Interpretation, Interpretability, Trustworthiness",
		),
		item(2, "Adversarial Threats to Deep Learning Systems"),
		item(3, "Investigating Adversarial Defenses for Interpretable Systems"),
		item(4, "Hardening Deep Learning Systems Against Adversarial Threats"),
		item(5, title),
		item(6, "Deep Learning Systems: Threats and Defenses"),
	];
	const search = (query) =>
		searchScholarlyPapers(query, async (url) =>
			url.hostname === "api.openalex.org"
				? new Response("rate limited", { status: 429 })
				: Response.json({ status: "ok", message: { items } }),
		);

	const exact = await search(title);
	assert.equal(exact[0].title, title);
	assert.deepEqual(
		exact.slice(1).map((paper) => paper.doi),
		[
			"10.1109/example.1",
			"10.1109/example.2",
			"10.1109/example.3",
			"10.1109/example.4",
			"10.1109/example.6",
		],
	);
	// Without its subtitle, and in a different case.
	const short = await search("hardening interpretable deep learning systems");
	assert.equal(short[0].title, title);
	// A topic search keeps the provider's order.
	const topic = await search("deep learning");
	assert.equal(topic[0].doi, "10.1109/example.1");
});
