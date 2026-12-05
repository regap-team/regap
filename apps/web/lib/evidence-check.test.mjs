import assert from "node:assert/strict";
import test from "node:test";

import {
	checkFingerprint,
	checkOffline,
	checkRequest,
	checkState,
	groundVerdicts,
	isCheckRequest,
	isEvidenceCheck,
	mergeEvidenceChecks,
	toChecks,
	verdictCounts,
} from "./evidence-check.ts";
import { isGap } from "./research-data.ts";
import { mergeWorkspaces } from "./workspace-merge.ts";

const evidence = (id, quote) => ({
	id,
	kind: "claim",
	quote,
	location: "p. 3",
	note: "",
	verified: true,
	createdAt: "2026-12-01T00:00:00.000Z",
});

const paper = {
	id: "manual-paper-1",
	title: "Hardening interpretable deep learning",
	authors: "Abdukhamidov, E.; Abuhmed, T.",
	year: 2024,
	venue: "TDSC",
	summary: "s",
	limitation: "l",
	evidence: [
		evidence(
			"evidence-a",
			"Interpretation models are also susceptible to adversarial inputs that fool the classifier and its Grad-CAM heatmap.",
		),
		evidence("evidence-b", "We report runtime on a GPU cluster."),
		evidence(
			"evidence-c",
			"Grad-CAM heatmaps remained stable under adversarial perturbations in our tests.",
		),
		evidence("evidence-unlinked", "Not linked to the gap."),
	],
};

const gap = {
	id: "gap-custom-1",
	title: "Do Grad-CAM heatmaps stay plausible under adversarial attacks?",
	confidence: "Needs validation",
	description:
		"Adversarial perturbations may fool the classifier while the Grad-CAM heatmap still looks plausible.",
	sourceIds: [paper.id],
	nextStep: "Run FGSM.",
	evidenceIds: ["evidence-a", "evidence-b", "evidence-c"],
};

test("builds a request with only the gap's linked passages", () => {
	const request = checkRequest(gap, [paper]);
	assert.deepEqual(
		request.passages.map((passage) => passage.id),
		["evidence-a", "evidence-b", "evidence-c"],
	);
	assert.equal(request.gap.question, gap.description);
	assert.ok(isCheckRequest(request));
	assert.ok(!isCheckRequest({ ...request, passages: [] }));
	assert.ok(
		!isCheckRequest({
			...request,
			passages: [{ ...request.passages[0], id: "paper-1" }],
		}),
	);
});

test("grounds model verdicts to the passages that were sent", () => {
	const { passages } = checkRequest(gap, [paper]);
	const grounded = groundVerdicts(
		[
			{ evidenceId: "evidence-a", verdict: "SUPPORTS", reason: "Yes." },
			{ evidenceId: "evidence-a", verdict: "weak", reason: "Duplicate." },
			{ evidenceId: "evidence-zzz", verdict: "supports", reason: "Unknown." },
			{ evidenceId: "evidence-b", verdict: "maybe", reason: "Bad verdict." },
			{
				evidenceId: "evidence-c",
				verdict: "contradicts",
				reason: "Unlike evidence-a it says heatmaps stay stable.",
			},
		],
		passages,
	);
	assert.deepEqual(
		grounded.map((item) => [item.evidenceId, item.verdict]),
		[
			["evidence-a", "supports"],
			["evidence-c", "contradicts"],
		],
	);
	assert.ok(!grounded[1].reason.includes("evidence-a"));
});

test("offline check flags support, weak and contrary passages", () => {
	const verdicts = checkOffline(checkRequest(gap, [paper]));
	const byId = Object.fromEntries(
		verdicts.map((item) => [item.evidenceId, item.verdict]),
	);
	assert.equal(byId["evidence-a"], "supports");
	assert.equal(byId["evidence-b"], "weak");
	assert.equal(byId["evidence-c"], "contradicts");
});

test("checks go stale when the gap or quote changes", () => {
	const verdicts = checkOffline(checkRequest(gap, [paper]));
	const checks = toChecks(verdicts, gap, [paper], "keywords", undefined);
	assert.ok(checks.every(isEvidenceCheck));
	const checked = { ...gap, evidenceChecks: checks };
	assert.equal(checkState(checked, paper.evidence[0]).status, "current");
	const edited = { ...checked, description: `${gap.description} Updated.` };
	assert.equal(checkState(edited, paper.evidence[0]).status, "stale");
	assert.notEqual(
		checkFingerprint(gap, paper.evidence[0]),
		checkFingerprint(edited, paper.evidence[0]),
	);
	assert.deepEqual(verdictCounts(checked, paper.evidence.slice(0, 3)), {
		supports: 1,
		weak: 1,
		contradicts: 1,
		unchecked: 0,
	});
});

test("gaps with checks validate and merge newest-first", () => {
	const older = toChecks(
		[{ evidenceId: "evidence-a", verdict: "weak", reason: "Old." }],
		gap,
		[paper],
		"keywords",
		undefined,
		"2026-12-01T00:00:00.000Z",
	);
	const newer = toChecks(
		[{ evidenceId: "evidence-a", verdict: "supports", reason: "New." }],
		gap,
		[paper],
		"ai",
		"gemini",
		"2026-12-02T00:00:00.000Z",
	);
	assert.ok(isGap({ ...gap, evidenceChecks: newer }));
	assert.ok(
		!isGap({ ...gap, evidenceChecks: [{ ...newer[0], verdict: "maybe" }] }),
	);
	assert.equal(mergeEvidenceChecks(newer, older)?.[0].verdict, "supports");
	assert.equal(mergeEvidenceChecks(older, newer)?.[0].verdict, "supports");

	const records = (checks) => ({
		customPapers: [paper],
		customGaps: [{ ...gap, evidenceChecks: checks }],
		savedGapIds: [],
		experiments: [],
	});
	const { workspace } = mergeWorkspaces(records(older), records(newer));
	assert.equal(workspace.customGaps[0].evidenceChecks[0].verdict, "supports");
});
