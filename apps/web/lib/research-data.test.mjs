import assert from "node:assert/strict";
import test from "node:test";

import {
	doiUrl,
	isAppearance,
	isBooleanSetting,
	isExperimentList,
	isGapList,
	isHttpUrl,
	isPaperList,
	isSavedIdList,
	paperSourceUrl,
	parseResultsFile,
	parseWorkspaceExport,
	predictionFlipped,
	selectVisibleSamples,
	summarizeResults,
} from "./research-data.ts";
import { buildResearchReport } from "./research-report.ts";

const paper = {
	id: "manual-p1",
	title: "GPU scheduling under memory pressure",
	authors: "Researcher",
	year: 2026,
	venue: "Local draft",
	summary: "A verified abstract will be supplied later.",
	limitation: "Not yet assessed.",
	doi: "10.1000/test.2026",
	url: "https://example.org/paper",
};

const gap = {
	id: "gap-custom-1",
	title: "Latency versus paging",
	description: "A proposed relationship to investigate.",
	nextStep: "Compare representative prior systems and baselines.",
	confidence: "Needs validation",
	sourceIds: ["manual-p1"],
};

const experiment = {
	id: "experiment-1",
	gapId: "gap-custom-1",
	title: "Compare memory-aware scheduling",
	hypothesis: "P95 latency should fall under memory pressure.",
	baseline: "Static scheduling",
	metric: "P95 latency (ms)",
	status: "planned",
	createdAt: "2026-11-05T12:00:00.000Z",
};

function backup(overrides = {}) {
	return {
		format: "regap-local-export",
		version: 1,
		exportedAt: "2026-11-06T00:00:00.000Z",
		customPapers: [paper],
		customGaps: [gap],
		savedGapIds: ["gap-custom-1"],
		experiments: [experiment],
		...overrides,
	};
}

test("valid saved research data is accepted", () => {
	assert.equal(isPaperList([paper]), true);
	assert.equal(isGapList([gap]), true);
	assert.equal(isExperimentList([experiment]), true);
	assert.equal(isSavedIdList(["gap-custom-1"]), true);
	assert.equal(isAppearance("dark"), true);
	assert.equal(isAppearance("sepia"), false);
});

test("malformed and duplicate persisted state is rejected before rendering", () => {
	for (const value of [null, {}, "[]", [{ title: "invalid" }]]) {
		assert.equal(isPaperList(value), false);
		assert.equal(isGapList(value), false);
		assert.equal(isExperimentList(value), false);
	}
	assert.equal(isPaperList([paper, { ...paper }]), false);
	assert.equal(isGapList([gap, { ...gap }]), false);
	assert.equal(isExperimentList([experiment, { ...experiment }]), false);
	assert.equal(isSavedIdList(["gap-1", "gap-1"]), false);
	assert.equal(isSavedIdList([1, "gap-1"]), false);
});

test("unknown protocols and malformed DOIs cannot become active links", () => {
	assert.equal(isHttpUrl("https://example.org/paper"), true);
	assert.equal(isHttpUrl("http://example.org/paper"), true);
	assert.equal(isHttpUrl("javascript:alert(1)"), false);
	assert.equal(isHttpUrl("data:text/html,test"), false);
	assert.equal(isHttpUrl("not a URL"), false);
	assert.equal(doiUrl("bad DOI"), null);
	assert.equal(
		doiUrl("10.1234/valid.paper"),
		"https://doi.org/10.1234/valid.paper",
	);
	assert.equal(doiUrl("10.1234/ab/cd"), "https://doi.org/10.1234/ab/cd");
	assert.equal(paperSourceUrl(paper), paper.url);
	assert.equal(
		paperSourceUrl({ ...paper, url: undefined }),
		"https://doi.org/10.1000/test.2026",
	);
	assert.equal(
		paperSourceUrl({ ...paper, url: "javascript:bad", doi: undefined }),
		null,
	);
});

test("valid backup restores user-created papers, gaps and experiments", () => {
	assert.deepEqual(parseWorkspaceExport(backup()), backup());
	assert.deepEqual(
		parseWorkspaceExport(
			backup({
				customPapers: [],
				customGaps: [],
				savedGapIds: [],
				experiments: [],
			}),
		),
		backup({
			customPapers: [],
			customGaps: [],
			savedGapIds: [],
			experiments: [],
		}),
	);
});

test("missing or invalid backup fields are rejected", () => {
	for (const payload of [
		null,
		[],
		backup({ format: "untrusted" }),
		backup({ version: 7 }),
		backup({ customPapers: null }),
		backup({ customGaps: "not an array" }),
		backup({ experiments: [{ ...experiment, status: "unknown" }] }),
		backup({ savedGapIds: ["gap-custom-1", "gap-custom-1"] }),
	]) {
		assert.throws(() => parseWorkspaceExport(payload));
	}
});

test("backups with broken paper or gap links cannot be imported", () => {
	assert.throws(
		() =>
			parseWorkspaceExport(
				backup({ customGaps: [{ ...gap, sourceIds: ["manual-missing"] }] }),
			),
		/missing paper/,
	);
	assert.throws(
		() =>
			parseWorkspaceExport(
				backup({
					experiments: [{ ...experiment, gapId: "gap-custom-missing" }],
				}),
			),
		/missing gap/,
	);
	assert.throws(
		() => parseWorkspaceExport(backup({ savedGapIds: ["gap-custom-missing"] })),
		/missing shortlisted gap/,
	);
});

test("demo fixture IDs can be resolved without importing the fixtures", () => {
	const builtInGap = { ...gap, sourceIds: ["paper-1"] };
	const plan = { ...experiment, gapId: "gap-1" };
	assert.doesNotThrow(() =>
		parseWorkspaceExport(
			backup({
				customPapers: [],
				customGaps: [builtInGap],
				experiments: [plan],
			}),
			["paper-1"],
			["gap-1"],
		),
	);
});

test("legacy orphaned gaps are preserved for manual recovery", () => {
	assert.equal(isGapList([{ ...gap, sourceIds: [] }]), true);
});

test("Crossref imports and their provenance survive backup validation", () => {
	const imported = {
		...paper,
		id: "imported-crossref-1",
		provenance: {
			provider: "Crossref",
			sourceId: "https://doi.org/10.1000/test.2026",
			retrievedAt: "2026-12-03T00:00:00.000Z",
		},
	};
	assert.equal(isPaperList([imported]), true);
	assert.equal(
		parseWorkspaceExport(
			backup({
				version: 2,
				customPapers: [imported],
				customGaps: [],
				experiments: [],
				savedGapIds: [],
			}),
		).customPapers[0].provenance.provider,
		"Crossref",
	);
	for (const provenance of [
		{ ...imported.provenance, provider: "Unknown source" },
		{
			...imported.provenance,
			sourceId: "https://untrusted.example/10.1000/test.2026",
		},
		{ ...imported.provenance, sourceId: "https://doi.org/not-a-doi" },
		{ ...imported.provenance, sourceId: "https://doi.org/10.1000/%E0%A4%A" },
		{ ...imported.provenance, retrievedAt: "not a date" },
	])
		assert.equal(isPaperList([{ ...imported, provenance }]), false);
});

test("sample visibility keeps every sample when samples are shown", () => {
	const samplePapers = [{ id: "paper-1" }, { id: "paper-2" }];
	const sampleGaps = [{ id: "gap-1", sourceIds: ["paper-1"] }];
	const visible = selectVisibleSamples({
		showSamples: true,
		samplePapers,
		sampleGaps,
		customGaps: [],
		savedGapIds: [],
		experiments: [],
	});
	assert.deepEqual(visible, { papers: samplePapers, gaps: sampleGaps });
});

test("hiding samples removes unreferenced samples only", () => {
	const samplePapers = [
		{ id: "paper-1" },
		{ id: "paper-2" },
		{ id: "paper-3" },
		{ id: "paper-4" },
		{ id: "paper-5" },
	];
	const sampleGaps = [
		{ id: "gap-1", sourceIds: ["paper-1"] },
		{ id: "gap-2", sourceIds: ["paper-2"] },
		{ id: "gap-3", sourceIds: ["paper-5"] },
		{ id: "gap-4", sourceIds: ["paper-5"] },
	];
	const visible = selectVisibleSamples({
		showSamples: false,
		samplePapers,
		sampleGaps,
		customGaps: [
			{
				id: "gap-custom-a",
				sourceIds: ["manual-x", "paper-3"],
				reviews: [{ sourceIds: ["paper-4"] }],
			},
		],
		savedGapIds: ["gap-1"],
		experiments: [{ gapId: "gap-2" }],
	});
	assert.deepEqual(
		visible.gaps.map((gap) => gap.id),
		["gap-1", "gap-2"],
	);
	assert.deepEqual(
		visible.papers.map((paper) => paper.id),
		["paper-1", "paper-2", "paper-3", "paper-4"],
	);
});

test("hiding samples with no references leaves no sample records", () => {
	const visible = selectVisibleSamples({
		showSamples: false,
		samplePapers: [{ id: "paper-1" }],
		sampleGaps: [{ id: "gap-1", sourceIds: ["paper-1"] }],
		customGaps: [],
		savedGapIds: [],
		experiments: [],
	});
	assert.deepEqual(visible, { papers: [], gaps: [] });
});

test("boolean settings validate strictly", () => {
	assert.equal(isBooleanSetting(false), true);
	assert.equal(isBooleanSetting("false"), false);
});

const pixel =
	"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const result = {
	id: "result-1",
	sampleId: "CIFAR-10 test #1042",
	trueLabel: "cat",
	attack: "FGSM",
	epsilon: 8 / 255,
	original: { predictedLabel: "cat", confidence: 0.92, heatmap: pixel },
	perturbed: { predictedLabel: "dog", confidence: 0.71, heatmap: pixel },
	similarity: { metric: "SSIM", value: 0.84 },
	notes: "Attention stays on the face.",
	recordedAt: "2026-12-03T12:00:00.000Z",
};

test("experiments with original vs. perturbed results round-trip in a v3 backup", () => {
	const withResults = { ...experiment, results: [result] };
	assert.equal(isExperimentList([withResults]), true);
	const payload = backup({ version: 3, experiments: [withResults] });
	assert.deepEqual(parseWorkspaceExport(payload), payload);
});

test("v1 and v2 backups without results still import", () => {
	assert.doesNotThrow(() => parseWorkspaceExport(backup({ version: 1 })));
	assert.doesNotThrow(() => parseWorkspaceExport(backup({ version: 2 })));
});

test("malformed results and heatmaps are rejected", () => {
	for (const bad of [
		{ ...result, id: "not-a-result" },
		{ ...result, epsilon: 8 },
		{ ...result, original: { ...result.original, confidence: 1.2 } },
		{ ...result, perturbed: { ...result.perturbed, predictedLabel: "" } },
		{
			...result,
			original: { ...result.original, heatmap: "javascript:alert(1)" },
		},
		{
			...result,
			original: {
				...result.original,
				heatmap: "data:image/svg+xml;base64,PHN2Zz4=",
			},
		},
		{ ...result, similarity: { metric: "SSIM", value: "high" } },
		{ ...result, recordedAt: "yesterday" },
	])
		assert.equal(
			isExperimentList([{ ...experiment, results: [bad] }]),
			false,
			JSON.stringify(Object.keys(bad)),
		);
	assert.equal(
		isExperimentList([{ ...experiment, results: [result, { ...result }] }]),
		false,
	);
});

test("result summary reports flips, confidence shift and similarity", () => {
	assert.equal(predictionFlipped(result), true);
	assert.equal(
		predictionFlipped({
			...result,
			perturbed: { ...result.perturbed, predictedLabel: " Cat " },
		}),
		false,
	);
	const summary = summarizeResults([
		result,
		{
			...result,
			id: "result-2",
			perturbed: { predictedLabel: "cat", confidence: 0.88 },
			similarity: { metric: "ssim", value: 0.96 },
		},
	]);
	assert.equal(summary.samples, 2);
	assert.equal(summary.flipRate, 0.5);
	assert.ok(Math.abs(summary.meanConfidenceShift - -0.125) < 1e-9);
	assert.ok(Math.abs(summary.meanSimilarity - 0.9) < 1e-9);
	assert.equal(
		summarizeResults([
			result,
			{ ...result, id: "result-2", similarity: { metric: "IoU", value: 1 } },
		]).meanSimilarity,
		null,
	);
	assert.equal(summarizeResults([]).samples, 0);
});

test("research notebook lists recorded results without embedding images", () => {
	const report = buildResearchReport(
		backup({ version: 3, experiments: [{ ...experiment, results: [result] }] }),
	);
	assert.match(report, /Recorded results: original vs\. perturbed/);
	assert.match(report, /\| CIFAR-10 test #1042 \| cat \| FGSM/);
	assert.match(report, /≈ 8\/255/);
	assert.doesNotMatch(report, /data:image/);
});

test("results files append to an experiment and skip already recorded IDs", () => {
	const second = { ...result, id: "result-2", sampleId: "CIFAR-10 test #7" };
	assert.deepEqual(parseResultsFile([result, second]), {
		results: [result, second],
		skipped: 0,
	});
	assert.deepEqual(parseResultsFile({ results: [result, second] }, [result]), {
		results: [second],
		skipped: 1,
	});
	for (const bad of [
		[],
		{},
		"results",
		[{ ...result, epsilon: 8 }],
		[result, { ...result }],
	])
		assert.throws(() => parseResultsFile(bad), JSON.stringify(bad));
	const many = Array.from({ length: 50 }, (_, i) => ({
		...result,
		id: `result-many-${i}`,
	}));
	assert.equal(parseResultsFile(many).results.length, 50);
	assert.throws(
		() => parseResultsFile(many, [{ ...result, id: "result-old" }]),
		/49 more fit/,
	);
	assert.throws(() => parseResultsFile([...many, second]), /up to 50/);
});
