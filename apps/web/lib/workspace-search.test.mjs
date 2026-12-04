import assert from "node:assert/strict";
import test from "node:test";

import { normalizeText, searchWorkspace, snippet } from "./workspace-search.ts";

const papers = [
	{
		id: "manual-a",
		title: "Hardening Interpretable Deep Learning Systems",
		authors: "Eldor Abdukhamidov, Tamer Abuhmed",
		year: 2024,
		venue: "IEEE TDSC",
		summary: "AdvEdge attacks",
		limitation: "",
		evidence: [
			{
				id: "evidence-1",
				kind: "claim",
				quote:
					"Similar to prediction models, interpretation models are also susceptible to adversarial inputs.",
				location: "p. 3963, Abstract",
				note: "",
				verified: true,
				createdAt: "2026-12-01T00:00:00.000Z",
			},
		],
	},
];
const gaps = [
	{
		id: "gap-custom-1",
		title: "Do Grad-CAM explanations stay plausible under FGSM attacks?",
		confidence: "Needs validation",
		description: "Small perturbations may flip predictions.",
		sourceIds: ["manual-a"],
		nextStep: "Compare against PGD.",
	},
];
const experiments = [
	{
		id: "experiment-1",
		gapId: "gap-custom-1",
		title: "FGSM 8/255 vs. Grad-CAM",
		hypothesis: "Heatmaps stay similar",
		baseline: "Clean accuracy",
		metric: "SSIM",
		status: "complete",
		createdAt: "2026-12-01T00:00:00.000Z",
		results: [
			{
				id: "result-1",
				sampleId: "CIFAR-10 test #3177",
				trueLabel: "airplane",
				attack: "FGSM",
				epsilon: 8 / 255,
				original: { predictedLabel: "airplane", confidence: 0.7 },
				perturbed: { predictedLabel: "bird", confidence: 0.9 },
				notes: "",
				recordedAt: "2026-12-01T00:00:00.000Z",
			},
		],
	},
];

test("search finds passages, gaps and experiments with every term", () => {
	const results = searchWorkspace(
		{ papers, gaps, experiments },
		"susceptible adversarial",
	);
	assert.equal(results.evidence.length, 1);
	assert.equal(results.evidence[0].paperId, "manual-a");
	assert.equal(results.papers.length, 0);
	assert.equal(
		searchWorkspace({ papers, gaps, experiments }, "grad-cam fgsm").gaps.length,
		1,
	);
	assert.equal(
		searchWorkspace({ papers, gaps, experiments }, "bird").experiments.length,
		1,
	);
	assert.equal(
		searchWorkspace({ papers, gaps, experiments }, "abuhmed").papers.length,
		1,
	);
	assert.equal(searchWorkspace({ papers, gaps, experiments }, "  ").total, 0);
	assert.equal(
		searchWorkspace({ papers, gaps, experiments }, "zebra").total,
		0,
	);
});

test("search ignores case and accents and trims long snippets", () => {
	assert.equal(normalizeText("Crème Brûlée"), "creme brulee");
	const long = `${"a ".repeat(100)}needle${" b".repeat(100)}`;
	const cut = snippet(long, "needle", 20);
	assert.match(cut, /^….*needle.*…$/);
	assert.ok(cut.length < 60);
});
