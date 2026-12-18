import assert from "node:assert/strict";
import test from "node:test";

import { gapReviewLabel } from "./research-data.ts";
import { describeMerge, mergeWorkspaces } from "./workspace-merge.ts";

const passage = (id) => ({
	id,
	kind: "claim",
	quote: `Quote ${id}`,
	location: "p. 1",
	note: "",
	verified: true,
	createdAt: "2026-12-01T00:00:00.000Z",
});

const paper = (id, evidence = []) => ({
	id,
	title: `Paper ${id}`,
	authors: "A. Author",
	year: 2024,
	venue: "Venue",
	summary: "",
	limitation: "",
	evidence,
});

const result = (id) => ({
	id,
	sampleId: id,
	trueLabel: "cat",
	attack: "FGSM",
	epsilon: 8 / 255,
	original: { predictedLabel: "cat", confidence: 0.9 },
	perturbed: { predictedLabel: "dog", confidence: 0.7 },
	notes: "",
	recordedAt: "2026-12-01T00:00:00.000Z",
});

const experiment = (id, results = []) => ({
	id,
	gapId: "gap-custom-1",
	title: id,
	hypothesis: "h",
	baseline: "b",
	metric: "m",
	status: "complete",
	createdAt: "2026-12-01T00:00:00.000Z",
	results,
});

const gap = (overrides = {}) => ({
	id: "gap-custom-1",
	title: "Gap",
	confidence: "Needs validation",
	description: "d",
	sourceIds: ["manual-a"],
	nextStep: "n",
	evidenceIds: ["evidence-a1"],
	updatedAt: "2026-12-01T00:00:00.000Z",
	...overrides,
});

test("merging keeps local records and adds new ones from the backup", () => {
	const current = {
		customPapers: [paper("manual-a", [passage("evidence-a1")])],
		customGaps: [gap()],
		savedGapIds: [],
		experiments: [experiment("experiment-1", [result("result-1")])],
	};
	const incoming = {
		customPapers: [
			paper("manual-a", [passage("evidence-a1"), passage("evidence-a2")]),
			paper("manual-b"),
		],
		customGaps: [
			gap({
				title: "Gap (edited later)",
				sourceIds: ["manual-a", "manual-b"],
				evidenceIds: ["evidence-a2"],
				updatedAt: "2026-12-02T00:00:00.000Z",
			}),
		],
		savedGapIds: ["gap-custom-1"],
		experiments: [
			experiment("experiment-1", [result("result-1"), result("result-2")]),
			experiment("experiment-2"),
		],
	};
	const { workspace, report } = mergeWorkspaces(current, incoming);
	assert.deepEqual(
		workspace.customPapers.map((p) => p.id),
		["manual-a", "manual-b"],
	);
	assert.deepEqual(
		workspace.customPapers[0].evidence.map((e) => e.id),
		["evidence-a1", "evidence-a2"],
	);
	assert.equal(workspace.customGaps.length, 1);
	assert.equal(workspace.customGaps[0].title, "Gap (edited later)");
	assert.deepEqual(workspace.customGaps[0].sourceIds, ["manual-a", "manual-b"]);
	assert.deepEqual(workspace.customGaps[0].evidenceIds, [
		"evidence-a1",
		"evidence-a2",
	]);
	assert.deepEqual(
		workspace.experiments[0].results.map((r) => r.id),
		["result-1", "result-2"],
	);
	assert.equal(workspace.experiments.length, 2);
	assert.deepEqual(workspace.savedGapIds, ["gap-custom-1"]);
	assert.deepEqual(report, {
		papers: { added: 1, updated: 1 },
		passages: { added: 1 },
		gaps: { added: 0, updated: 1 },
		experiments: { added: 1, updated: 1 },
		results: { added: 1 },
		shortlisted: { added: 1 },
	});
	assert.match(describeMerge(report), /^Merged 1 new paper, 1 passage/);
});

test("an older gap edit in the backup does not overwrite a newer local edit", () => {
	const current = {
		customPapers: [paper("manual-a", [passage("evidence-a1")])],
		customGaps: [
			gap({ title: "Local", updatedAt: "2026-12-03T00:00:00.000Z" }),
		],
		savedGapIds: [],
		experiments: [],
	};
	const incoming = {
		...current,
		customGaps: [gap({ title: "Old", updatedAt: "2026-11-01T00:00:00.000Z" })],
	};
	const { workspace, report } = mergeWorkspaces(current, incoming);
	assert.equal(workspace.customGaps[0].title, "Local");
	assert.equal(
		describeMerge(report),
		"Nothing new: every record in this backup is already in your workspace.",
	);
});

test("a review merged from a backup marks the same gap version as reviewed", () => {
	const review = {
		id: "review-1",
		decision: "retain",
		query: "q",
		rationale: "r",
		sourceIds: ["manual-a"],
		createdAt: "2026-12-02T00:00:00.000Z",
	};
	const current = {
		customPapers: [paper("manual-a", [passage("evidence-a1")])],
		customGaps: [gap()],
		savedGapIds: [],
		experiments: [],
	};
	const reviewed = {
		...current,
		customGaps: [gap({ confidence: "Evidence reviewed", reviews: [review] })],
	};
	const [merged] = mergeWorkspaces(current, reviewed).workspace.customGaps;
	assert.equal(merged.confidence, "Evidence reviewed");
	assert.equal(gapReviewLabel(merged), "Retained for investigation");

	// A local edit after that review keeps the gap unreviewed.
	const edited = {
		...current,
		customGaps: [
			gap({ title: "Edited", updatedAt: "2026-12-03T00:00:00.000Z" }),
		],
	};
	const [stillOpen] = mergeWorkspaces(edited, reviewed).workspace.customGaps;
	assert.equal(stillOpen.title, "Edited");
	assert.equal(stillOpen.confidence, "Needs validation");
	assert.equal(gapReviewLabel(stillOpen), "Needs validation");
});
