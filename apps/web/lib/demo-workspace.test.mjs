import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
	buildCoverageMatrix,
	experimentCoverage,
	paperCoverage,
} from "./coverage.ts";
import { setupCompleteness } from "./experiment-setup.ts";
import {
	currentGapReview,
	gapReviewLabel,
	parseWorkspaceExport,
	summarizeResults,
} from "./research-data.ts";
import { epsilonSummary } from "./results-import.ts";
import { setupLatex, setupMarkdown } from "./setup-export.ts";
import { buildTraceChains, isFullyTraced } from "./traceability.ts";

// The ready-to-import demo for the final presentation
// (built by experiments/fgsm-gradcam/build-demo-workspace.mjs).
const demo = JSON.parse(
	readFileSync(
		new URL(
			"../../../experiments/fgsm-gradcam/results/regap/regap-demo-workspace.json",
			import.meta.url,
		),
		"utf8",
	),
);

test("demo workspace imports with the app's own validator", () => {
	const workspace = parseWorkspaceExport(demo);
	assert.equal(workspace.customPapers.length, 2);
	assert.equal(workspace.customGaps.length, 1);
	assert.equal(workspace.experiments.length, 4);
});

test("demo passages are source-checked and cite pages 3963–3964 and 3968", () => {
	const [paper] = parseWorkspaceExport(demo).customPapers;
	assert.equal(paper.doi, "10.1109/TDSC.2023.3341090");
	assert.equal(paper.evidence.length, 7);
	for (const evidence of paper.evidence) {
		assert.equal(evidence.verified, true);
		assert.match(evidence.location, /^p\. 396[348], /);
	}
});

test("the prior work the review found is an OpenAlex import with page-cited quotes", () => {
	const [, priorWork] = parseWorkspaceExport(demo).customPapers;
	assert.equal(
		priorWork.title,
		"Generalizing Adversarial Explanations with Grad-CAM",
	);
	assert.equal(priorWork.doi, "10.1109/cvprw56347.2022.00031");
	assert.equal(priorWork.provenance.provider, "OpenAlex");
	assert.equal(priorWork.evidence.length, 5);
	for (const evidence of priorWork.evidence) {
		assert.equal(evidence.verified, true);
		assert.match(evidence.location, /^p\. 18[789], /);
	}
});

test("the demo gap was narrowed after review and is retained for investigation", () => {
	const [gap] = parseWorkspaceExport(demo).customGaps;
	assert.equal(gapReviewLabel(gap), "Retained for investigation");
	assert.equal(currentGapReview(gap).decision, "retain");
	assert.equal(gap.confidence, "Evidence reviewed");
	assert.deepEqual(
		gap.reviews.map((review) => review.decision),
		["revise", "retain"],
	);
	assert.match(gap.title, /32×32 images\?$/);
	assert.equal(gap.history.length, 2);
	assert.equal(
		gap.history[0].snapshot.title,
		"Do Grad-CAM explanations stay plausible under FGSM attacks?",
	);
	assert.deepEqual(gap.sourceIds, [
		"manual-hardening-idls-tdsc-2024",
		"imported-openalex-W4280520013",
	]);
});

test("coverage shows FGSM × Grad-CAM covered by the prior work and by our experiments", () => {
	const workspace = parseWorkspaceExport(demo);
	const matrix = buildCoverageMatrix({
		papers: workspace.customPapers.map((paper) => paperCoverage(paper)),
		experiments: workspace.experiments.map((item) => experimentCoverage(item)),
		rowFacet: "attack",
		columnFacet: "explainer",
	});
	const cell = (row, column) =>
		matrix.cells[matrix.rows.indexOf(row)][matrix.columns.indexOf(column)];
	assert.equal(cell("FGSM", "Grad-CAM").state, "both");
	assert.equal(cell("FGSM", "CAM").state, "empty");
	assert.equal(cell("PGD", "CAM").state, "papers");
	assert.deepEqual(matrix.summary, {
		both: 1,
		papers: 12,
		ours: 0,
		empty: 7,
		total: 20,
	});
});

test("demo chain is fully traced from paper to every experiment", () => {
	const workspace = parseWorkspaceExport(demo);
	const [chain] = buildTraceChains(
		workspace.customPapers,
		workspace.customGaps,
		workspace.experiments,
	);
	assert.ok(isFullyTraced(chain));
	assert.equal(chain.experiments.length, 4);
	assert.equal(chain.evidence.length, 12);
	assert.deepEqual(chain.missingEvidenceIds, []);
});

test("demo ε = 8/255 headline numbers match the case-study results", () => {
	const experiment = parseWorkspaceExport(demo).experiments.find((e) =>
		e.id.endsWith("eps-8-255"),
	);
	assert.match(experiment.baseline, /Clean accuracy 89\.1%/);
	assert.match(experiment.metric, /accuracy 4\.3%, flip rate 86\.6%/);
	assert.equal(summarizeResults(experiment.results).samples, 20);
});

test("every demo experiment has a complete run setup that matches its results", () => {
	const { experiments } = parseWorkspaceExport(demo);
	for (const experiment of experiments) {
		const { setup } = experiment;
		assert.deepEqual(
			setupCompleteness(setup).missing.map((field) => field.label),
			[],
			experiment.id,
		);
		assert.equal(setup.epsilon, epsilonSummary(experiment.results));
		assert.equal(
			setup.checkpoint,
			"fca1b009ed1641cdac11337099ec9ceb66962c7329c1359eace8ea2295237223",
		);
		assert.match(setup.code, /^[0-9a-f]{40}$/);
		assert.equal(
			setup.command,
			"python fgsm_gradcam.py all --epochs 10 --per-class 100",
		);
		assert.deepEqual(
			experiment.history.map((version) => version.snapshot.setupRecorded),
			[undefined, 13],
		);
		assert.match(setupMarkdown(setup), /13 of 13 required items recorded\./);
		assert.match(setupLatex(experiment, setup), /\\toprule/);
	}
	assert.deepEqual(
		experiments.map((experiment) => experiment.setup.epsilon),
		["1/255", "2/255", "4/255", "8/255"],
	);
});
