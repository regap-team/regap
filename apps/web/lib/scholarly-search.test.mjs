import assert from "node:assert/strict";
import test from "node:test";
import {
	currentGapReview,
	gapReviewLabel,
	isPaperList,
	parseWorkspaceExport,
} from "./research-data.ts";
import { buildResearchReport } from "./research-report.ts";
import {
	findDuplicatePaper,
	normalizeOpenAlexWork,
	reconstructAbstract,
	searchScholarlyPapers,
} from "./scholarly-search.ts";

const timestamp = "2026-12-03T00:00:00.000Z";
const work = {
	id: "https://openalex.org/W4404783553",
	display_name:
		"LLM-A*: Large Language Model Enhanced Incremental Heuristic Search on Path Planning",
	publication_year: 2024,
	doi: "https://doi.org/10.18653/v1/2024.findings-emnlp.60",
	authorships: [{ author: { display_name: "Silin Meng" } }],
	primary_location: {
		landing_page_url: "https://aclanthology.org/2024.findings-emnlp.60/",
		source: { display_name: "Findings of EMNLP" },
	},
	abstract_inverted_index: { Path: [0], planning: [1], matters: [2] },
};
const paper = normalizeOpenAlexWork(work, timestamp);

test("OpenAlex metadata maps to a persisted paper without fabricating limitations", () => {
	assert.equal(isPaperList([paper]), true);
	assert.equal(paper.doi, "10.18653/v1/2024.findings-emnlp.60");
	assert.equal(paper.provenance.retrievedAt, timestamp);
	assert.equal(paper.summary, "Path planning matters");
	assert.match(paper.limitation, /Not yet assessed/);
	const missing = normalizeOpenAlexWork(
		{
			...work,
			authorships: [],
			primary_location: null,
			abstract_inverted_index: null,
		},
		timestamp,
	);
	assert.equal(missing.url, work.id);
	assert.match(missing.summary, /not supplied/);
	assert.equal(
		normalizeOpenAlexWork({ ...work, publication_year: null }, timestamp),
		null,
	);
	assert.equal(
		normalizeOpenAlexWork({ ...work, id: "javascript:alert(1)" }, timestamp),
		null,
	);
	assert.equal(
		reconstructAbstract({ example: [0, 90000, -1, "bad"] }),
		"example",
	);
});

test("duplicate matching covers DOI case, arXiv URL variants and manually entered titles", () => {
	assert.ok(
		findDuplicatePaper(paper, [
			{ ...paper, id: "manual-old", doi: paper.doi.toUpperCase() },
		]),
	);
	assert.ok(
		findDuplicatePaper(paper, [
			{
				...paper,
				id: "manual-old",
				doi: undefined,
				title: paper.title.toLowerCase().replace("*", ""),
			},
		]),
	);
	assert.ok(
		findDuplicatePaper({ ...paper, url: "https://arxiv.org/abs/2407.02511" }, [
			{
				...paper,
				id: "manual-other",
				title: "Different title",
				doi: undefined,
				url: "https://arxiv.org/pdf/2407.02511.pdf",
			},
		]),
	);
	assert.equal(
		findDuplicatePaper(paper, [
			{
				...paper,
				id: "manual-other",
				doi: "10.1000/other",
				title: "Different title",
				url: "https://example.com/other",
			},
		]),
		undefined,
	);
});

test("search uses bounded literal queries and handles provider failures", async () => {
	let requested;
	const fetcher = async (url) => {
		requested = url;
		return Response.json({ results: [work, work, { invalid: true }] });
	};
	const results = await searchScholarlyPapers("LLM-A* planning", fetcher);
	assert.equal(results.length, 1);
	assert.equal(requested.origin, "https://api.openalex.org");
	assert.equal(requested.searchParams.get("search"), "LLM-A planning");
	assert.equal(requested.searchParams.get("per-page"), "10");
	await assert.rejects(searchScholarlyPapers("ab", fetcher), /3 and 300/);
	await assert.rejects(
		searchScholarlyPapers(
			"planning",
			async () => new Response("", { status: 429 }),
		),
		/limit/,
	);
	await assert.rejects(
		searchScholarlyPapers("planning", async () => Response.json({ nope: [] })),
		/unexpected response/,
	);
});

const evidence = {
	id: "evidence-1",
	kind: "limitation",
	quote: "Example fixture quote.",
	location: "Page 3",
	note: "Fixture interpretation",
	verified: true,
	createdAt: timestamp,
};
const gap = {
	id: "gap-custom-1",
	title: "Test question",
	confidence: "Evidence reviewed",
	description: "An example question",
	sourceIds: [paper.id],
	evidenceIds: [evidence.id],
	nextStep: "Check related work",
	reviews: [
		{
			id: "review-1",
			decision: "revise",
			query: "related work",
			rationale: "More evidence needed",
			sourceIds: [paper.id],
			createdAt: timestamp,
		},
	],
};
const backup = {
	format: "regap-local-export",
	version: 2,
	exportedAt: timestamp,
	customPapers: [{ ...paper, evidence: [evidence] }],
	customGaps: [gap],
	experiments: [],
	savedGapIds: [],
};

test("version 2 round-trips imported sources, passage links and review history", () => {
	assert.deepEqual(
		parseWorkspaceExport(JSON.parse(JSON.stringify(backup))),
		backup,
	);
	assert.equal(
		parseWorkspaceExport({
			...backup,
			version: 1,
			customGaps: [],
			customPapers: [
				{
					...paper,
					id: "manual-legacy",
					evidence: undefined,
					provenance: undefined,
				},
			],
		}).version,
		1,
	);
});

test("backups reject malformed evidence, unrelated passages and missing review sources", () => {
	assert.throws(() =>
		parseWorkspaceExport({
			...backup,
			customPapers: [{ ...paper, evidence: [{ ...evidence, quote: "" }] }],
		}),
	);
	assert.throws(
		() =>
			parseWorkspaceExport({
				...backup,
				customGaps: [{ ...gap, evidenceIds: ["evidence-missing"] }],
			}),
		/evidence/,
	);
	assert.throws(
		() =>
			parseWorkspaceExport({
				...backup,
				customGaps: [
					{
						...gap,
						reviews: [{ ...gap.reviews[0], sourceIds: ["manual-missing"] }],
					},
				],
			}),
		/review with a missing paper/,
	);
	assert.throws(
		() =>
			parseWorkspaceExport({
				...backup,
				customPapers: [
					{ ...paper, evidence: [evidence] },
					{ ...paper, id: "manual-other", evidence: [evidence] },
				],
			}),
		/duplicate evidence/,
	);
});

test("editing a candidate invalidates its current decision without erasing review history", () => {
	assert.equal(gapReviewLabel(gap), "Revision required");
	assert.equal(currentGapReview(gap).decision, "revise");
	const edited = {
		...gap,
		updatedAt: "2026-12-03T01:00:00.000Z",
		confidence: "Needs validation",
	};
	assert.equal(currentGapReview(edited), undefined);
	assert.equal(gapReviewLabel(edited), "Needs validation");
	assert.equal(
		parseWorkspaceExport({ ...backup, customGaps: [edited] }).customGaps[0]
			.reviews.length,
		1,
	);
});

test("research notebook preserves quotes, source identifiers, decisions and experiment links", () => {
	const notebook = buildResearchReport({
		...backup,
		experiments: [
			{
				id: "experiment-1",
				gapId: gap.id,
				title: "Test plan",
				hypothesis: "A test hypothesis",
				baseline: "A*",
				metric: "Runtime",
				status: "planned",
				createdAt: timestamp,
			},
		],
	});
	assert.match(notebook, /10\.18653\/v1\/2024.findings-emnlp.60/);
	assert.match(notebook, /> Example fixture quote\./);
	assert.match(notebook, /Page 3/);
	assert.match(notebook, /Revision required/);
	assert.match(notebook, /More evidence needed/);
	assert.match(notebook, /Test plan/);
	assert.doesNotMatch(notebook, /Memory-Aware Scheduling/);
});
