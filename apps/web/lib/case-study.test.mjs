import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
	CASE_STUDY_SUMMARY,
	CASE_STUDY_URL,
	pickExamplePair,
	pickFocusGap,
	STEALTHY_SIMILARITY,
	setupSummary,
	summarizeSweep,
} from "./case-study.ts";
import { parseWorkspaceExport, predictionFlipped } from "./research-data.ts";
import { hashForView, viewFromHash, viewIds } from "./views.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
// What a visitor opens with one click, and the file the experiment produced.
const bundled = read(`../public${CASE_STUDY_URL}`);
const produced = read(
	"../../../experiments/fgsm-gradcam/results/regap/regap-demo-workspace.json",
);
const workspace = parseWorkspaceExport(JSON.parse(bundled));

function result(id, { flipped = false, similarity, heatmaps = true } = {}) {
	const outcome = (label) => ({
		predictedLabel: label,
		confidence: 0.9,
		...(heatmaps ? { heatmap: "data:image/png;base64,AAAA" } : {}),
	});
	return {
		id: `result-${id}`,
		sampleId: id,
		trueLabel: "cat",
		attack: "FGSM",
		epsilon: 1 / 255,
		original: outcome("cat"),
		perturbed: outcome(flipped ? "dog" : "cat"),
		...(similarity === undefined
			? {}
			: { similarity: { metric: "SSIM", value: similarity } }),
		notes: "",
		recordedAt: "2026-12-01T00:00:00.000Z",
	};
}

function experiment(id, gapId, results = []) {
	return {
		id,
		gapId,
		title: id,
		hypothesis: "",
		baseline: "",
		metric: "",
		status: "planned",
		createdAt: "2026-12-01T00:00:00.000Z",
		results,
	};
}

function gap(id, updatedAt = "2026-12-01T00:00:00.000Z") {
	return { id, title: id, updatedAt };
}

test("the bundled case study is the experiment's demo workspace, byte for byte", () => {
	assert.equal(bundled, produced);
});

test("the case study summary on the welcome screen matches the bundled file", () => {
	const passages = workspace.customPapers.reduce(
		(sum, paper) => sum + paper.evidence.length,
		0,
	);
	const results = workspace.experiments.reduce(
		(sum, item) => sum + (item.results?.length ?? 0),
		0,
	);
	assert.equal(workspace.customGaps[0]?.title, CASE_STUDY_SUMMARY.question);
	assert.equal(workspace.customPapers.length, CASE_STUDY_SUMMARY.papers);
	assert.equal(passages, CASE_STUDY_SUMMARY.passages);
	assert.equal(workspace.customGaps.length, CASE_STUDY_SUMMARY.gaps);
	assert.equal(workspace.experiments.length, CASE_STUDY_SUMMARY.experiments);
	assert.equal(results, CASE_STUDY_SUMMARY.results);
});

test("the overview is about the gap with logged results", () => {
	const gaps = [
		gap("saved-but-empty", "2026-12-09T00:00:00.000Z"),
		gap("tested"),
	];
	const experiments = [
		experiment("planned", "saved-but-empty"),
		experiment("run", "tested", [result("a")]),
	];
	assert.equal(
		pickFocusGap(gaps, experiments, ["saved-but-empty"])?.id,
		"tested",
	);
});

test("without results the overview prefers planned work, then a shortlisted gap, then the newest", () => {
	const older = gap("older", "2026-12-01T00:00:00.000Z");
	const newer = gap("newer", "2026-12-05T00:00:00.000Z");
	assert.equal(
		pickFocusGap([newer, older], [experiment("plan", "older")], [])?.id,
		"older",
	);
	assert.equal(pickFocusGap([newer, older], [], ["older"])?.id, "older");
	assert.equal(pickFocusGap([older, newer], [], [])?.id, "newer");
	assert.equal(pickFocusGap([], [], []), undefined);
});

test("the case study sweep has one row per budget, smallest first", () => {
	const sweep = summarizeSweep([...workspace.experiments].reverse());
	assert.deepEqual(
		sweep.rows.map((row) => Math.round(row.epsilon * 255)),
		[1, 2, 4, 8],
	);
	assert.deepEqual(
		sweep.rows.map((row) => row.summary.flipRate),
		[0.3, 0.55, 0.8, 0.8],
	);
	assert.equal(sweep.samples, 80);
	assert.equal(sweep.similarityMetric, "SSIM");
	assert.equal(sweep.flippedScored, 49);
	// Flipped samples whose heatmap still matched the clean one.
	assert.equal(sweep.stealthy, 16);
});

test("the sweep leaves out experiments without results or with mixed settings", () => {
	const mixed = experiment("mixed", "g", [
		result("a"),
		{ ...result("b"), epsilon: 8 / 255 },
	]);
	const empty = experiment("empty", "g");
	const single = experiment("single", "g", [
		result("c", { flipped: true, similarity: STEALTHY_SIMILARITY }),
		result("d", { flipped: true, similarity: 0.5 }),
		result("e", { similarity: 0.95 }),
	]);
	const sweep = summarizeSweep([mixed, empty, single]);
	assert.deepEqual(
		sweep.rows.map((row) => row.experiment.id),
		["single"],
	);
	assert.equal(sweep.samples, 3);
	assert.equal(sweep.flippedScored, 2);
	assert.equal(sweep.stealthy, 1);
});

test("the sweep names no similarity metric when runs use different ones", () => {
	const ssim = experiment("ssim", "g", [result("a", { similarity: 0.9 })]);
	const pearson = experiment("pearson", "g", [
		{
			...result("b"),
			epsilon: 2 / 255,
			similarity: { metric: "Pearson r", value: 0.9 },
		},
	]);
	assert.equal(summarizeSweep([ssim, pearson]).similarityMetric, null);
});

test("the example pair is a flipped sample whose heatmap stayed most similar", () => {
	const pair = pickExamplePair(workspace.experiments);
	assert.ok(pair);
	assert.equal(predictionFlipped(pair.result), true);
	const best = Math.max(
		...workspace.experiments
			.flatMap((item) => item.results ?? [])
			.filter(predictionFlipped)
			.map((item) => item.similarity?.value ?? 0),
	);
	assert.equal(pair.result.similarity?.value, best);
	assert.ok(best >= STEALTHY_SIMILARITY);
});

test("an example pair needs both heatmaps", () => {
	assert.equal(
		pickExamplePair([
			experiment("x", "g", [result("a", { flipped: true, heatmaps: false })]),
		]),
		undefined,
	);
});

test("the setup line keeps the head of each field", () => {
	assert.deepEqual(setupSummary(workspace.experiments[0]?.setup), [
		"ResNet-18",
		"CIFAR-10 test split, 1000 images",
		"Grad-CAM on layer4",
	]);
	assert.deepEqual(setupSummary(undefined), []);
	assert.deepEqual(setupSummary({ model: "ViT-B/16" }), ["ViT-B/16"]);
});

test("every page has an address that leads back to it", () => {
	for (const view of viewIds) {
		assert.equal(viewFromHash(hashForView(view)), view);
	}
	assert.equal(hashForView("overview"), "");
	assert.equal(hashForView("experiments"), "#experiments");
	assert.equal(viewFromHash("#/trace"), "trace");
	assert.equal(viewFromHash("#unknown"), "overview");
	assert.equal(viewFromHash(""), "overview");
});
