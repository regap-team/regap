import assert from "node:assert/strict";
import test from "node:test";

import { isExperiment, isGap } from "./research-data.ts";
import {
	approvalState,
	diffGapSnapshots,
	MAX_VERSIONS,
	newComment,
	restoreGapVersion,
	withExperimentVersion,
	withGapVersion,
} from "./version-history.ts";
import { mergeWorkspaces } from "./workspace-merge.ts";

const gap = (overrides = {}) => ({
	id: "gap-custom-1",
	title: "Original title",
	confidence: "Needs validation",
	description: "Original question",
	sourceIds: ["paper-1"],
	nextStep: "Read more",
	evidenceIds: [],
	updatedAt: "2026-12-01T00:00:00.000Z",
	...overrides,
});

const experiment = (overrides = {}) => ({
	id: "experiment-1",
	gapId: "gap-custom-1",
	title: "Plan",
	hypothesis: "H",
	baseline: "B",
	metric: "M",
	status: "planned",
	createdAt: "2026-12-01T00:00:00.000Z",
	...overrides,
});

test("the first edit records the earlier state and the new version", () => {
	const before = gap();
	const after = withGapVersion(before, gap({ title: "New title" }), {
		author: "Jandos",
		now: "2026-12-02T00:00:00.000Z",
	});
	assert.equal(after.history.length, 2);
	assert.equal(after.history[0].snapshot.title, "Original title");
	assert.equal(after.history[1].snapshot.title, "New title");
	assert.equal(after.history[1].summary, "Changed title");
	assert.equal(after.history[1].author, "Jandos");
	assert.ok(isGap(after));
});

test("a new gap starts with one 'Created' version", () => {
	const created = withGapVersion(undefined, gap());
	assert.equal(created.history.length, 1);
	assert.equal(created.history[0].summary, "Created");
});

test("history keeps at most MAX_VERSIONS entries", () => {
	let current = withGapVersion(undefined, gap());
	for (let i = 0; i < MAX_VERSIONS + 5; i++)
		current = withGapVersion(current, { ...current, title: `Title ${i}` });
	assert.equal(current.history.length, MAX_VERSIONS);
	assert.equal(
		current.history.at(-1).snapshot.title,
		`Title ${MAX_VERSIONS + 4}`,
	);
});

test("diff lists changed fields and counts", () => {
	const changes = diffGapSnapshots(
		{
			title: "a",
			description: "d",
			nextStep: "n",
			sourceIds: ["x"],
			evidenceIds: [],
		},
		{
			title: "b",
			description: "d",
			nextStep: "n",
			sourceIds: ["x", "y"],
			evidenceIds: [],
		},
	);
	assert.deepEqual(
		changes.map((change) => change.label),
		["Title", "Source papers"],
	);
	assert.equal(changes[1].after, "2");
});

test("restore drops papers and passages that no longer exist", () => {
	const current = gap({ sourceIds: ["paper-2"] });
	const restored = restoreGapVersion(
		current,
		{
			id: "version-1",
			savedAt: "2026-12-01T00:00:00.000Z",
			summary: "Created",
			snapshot: {
				title: "Old",
				description: "Old question",
				nextStep: "Old step",
				sourceIds: ["paper-1", "paper-gone"],
				evidenceIds: ["evidence-1", "evidence-gone"],
			},
		},
		{
			paperIds: new Set(["paper-1", "paper-2"]),
			evidenceIdsForPapers: new Set(["evidence-1"]),
		},
	);
	assert.equal(restored.title, "Old");
	assert.deepEqual(restored.sourceIds, ["paper-1"]);
	assert.deepEqual(restored.evidenceIds, ["evidence-1"]);
	assert.equal(restored.confidence, "Needs validation");
});

test("experiment versions track status and result counts", () => {
	const first = withExperimentVersion(undefined, experiment());
	const second = withExperimentVersion(first, {
		...first,
		status: "complete",
	});
	assert.equal(second.history.at(-1).summary, "Changed status");
	assert.ok(isExperiment(second));
});

test("approvals count each person's latest vote since the last edit", () => {
	const g = gap({
		updatedAt: "2026-12-02T00:00:00.000Z",
		comments: [
			newComment("Ana", "approve", "", "2026-12-01T12:00:00.000Z"),
			newComment("Ben", "approve", "", "2026-12-03T00:00:00.000Z"),
			newComment("Cy", "approve", "", "2026-12-03T00:00:00.000Z"),
			newComment(
				"cy",
				"request-changes",
				"Cite more",
				"2026-12-04T00:00:00.000Z",
			),
			newComment("Dee", "comment", "Nice", "2026-12-04T00:00:00.000Z"),
		],
	});
	assert.ok(isGap(g));
	const state = approvalState(g);
	assert.deepEqual(state.approvedBy, ["Ben"]);
	assert.deepEqual(state.changesRequestedBy, ["cy"]);
});

test("invalid comments are rejected", () => {
	assert.equal(
		isGap(
			gap({
				comments: [
					{ id: "x", author: "", kind: "comment", text: "", createdAt: "bad" },
				],
			}),
		),
		false,
	);
});

test("merging unions comments and history from teammates", () => {
	const base = withGapVersion(undefined, gap());
	const mine = {
		...base,
		comments: [
			newComment("Ana", "comment", "Mine", "2026-12-02T00:00:00.000Z"),
		],
	};
	const theirs = {
		...withGapVersion(
			base,
			{ ...base, title: "Their title" },
			{ now: "2026-12-03T00:00:00.000Z" },
		),
		updatedAt: "2026-12-03T00:00:00.000Z",
		comments: [newComment("Ben", "approve", "", "2026-12-03T01:00:00.000Z")],
	};
	const exp = withExperimentVersion(undefined, experiment());
	const theirExp = withExperimentVersion(exp, { ...exp, status: "complete" });
	const { workspace } = mergeWorkspaces(
		{
			customPapers: [],
			customGaps: [mine],
			savedGapIds: [],
			experiments: [exp],
		},
		{
			customPapers: [],
			customGaps: [theirs],
			savedGapIds: [],
			experiments: [theirExp],
		},
	);
	const merged = workspace.customGaps[0];
	assert.equal(merged.title, "Their title");
	assert.equal(merged.comments.length, 2);
	assert.equal(merged.history.length, 2);
	assert.equal(workspace.experiments[0].status, "complete");
	assert.equal(workspace.experiments[0].history.length, 2);
});
