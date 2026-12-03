import assert from "node:assert/strict";
import test from "node:test";

import {
	buildTraceChains,
	citationAuthor,
	citationLabel,
	isFullyTraced,
	splitAuthors,
} from "./traceability.ts";

const evidence = (id, verified = true) => ({
	id,
	kind: "limitation",
	quote: "Explanations can be manipulated without changing the prediction.",
	location: "p. 7, Section 5.2",
	note: "",
	verified,
	createdAt: "2026-12-01T00:00:00.000Z",
});

const paper = {
	id: "manual-p1",
	title: "Hardening Interpretable Deep Learning Systems",
	authors: "Eldor Abdukhamidov, Mohammed Abuhamad, Simon S. Woo, Tamer Abuhmed",
	year: 2024,
	venue: "ACM Computing Surveys",
	summary: "Survey",
	limitation: "",
	evidence: [evidence("evidence-1"), evidence("evidence-2", false)],
};

const gap = {
	id: "gap-custom-1",
	title: "Does FGSM keep Grad-CAM plausible?",
	confidence: "Needs validation",
	description: "Question",
	sourceIds: ["manual-p1"],
	evidenceIds: ["evidence-1", "evidence-2"],
	nextStep: "Run the test",
};

const experiment = {
	id: "experiment-1",
	gapId: "gap-custom-1",
	title: "ResNet-18 FGSM vs Grad-CAM",
	hypothesis: "h",
	baseline: "b",
	metric: "m",
	status: "planned",
	createdAt: "2026-12-02T00:00:00.000Z",
};

test("citation authors use surname, pair and et al. forms", () => {
	assert.equal(citationAuthor(paper.authors), "Abdukhamidov et al.");
	assert.equal(
		citationAuthor("Ada Lovelace and Charles Babbage"),
		"Lovelace & Babbage",
	);
	assert.equal(citationAuthor("Abuhmed, T.; Woo, S."), "Abuhmed & Woo");
	assert.equal(citationAuthor("Tamer Abuhmed"), "Abuhmed");
	assert.equal(citationAuthor("Authors not supplied"), "Authors not supplied");
	assert.equal(citationAuthor("  "), "Unknown authors");
	assert.deepEqual(splitAuthors("A B, C D"), ["A B", "C D"]);
	assert.equal(citationLabel(paper), "Abdukhamidov et al., 2024");
});

test("trace chains resolve gap and experiment ID links", () => {
	const [chain] = buildTraceChains([paper], [gap], [experiment]);
	assert.deepEqual(
		chain.papers.map((item) => item.id),
		["manual-p1"],
	);
	assert.deepEqual(
		chain.evidence.map((item) => item.evidence.id),
		["evidence-1", "evidence-2"],
	);
	assert.equal(chain.evidence[0].paper, paper);
	assert.deepEqual(
		chain.experiments.map((item) => item.id),
		["experiment-1"],
	);
	assert.equal(chain.verifiedEvidenceCount, 1);
	assert.deepEqual(chain.completeStages, [
		"paper",
		"evidence",
		"gap",
		"experiment",
	]);
	assert.ok(isFullyTraced(chain));
});

test("trace chains report missing stages and dangling links", () => {
	const [chain] = buildTraceChains(
		[paper],
		[
			{
				...gap,
				sourceIds: ["manual-p1", "manual-missing"],
				evidenceIds: ["evidence-gone"],
			},
		],
		[{ ...experiment, gapId: "gap-other" }],
	);
	assert.deepEqual(chain.missingPaperIds, ["manual-missing"]);
	assert.deepEqual(chain.missingEvidenceIds, ["evidence-gone"]);
	assert.deepEqual(chain.completeStages, ["paper", "gap"]);
	assert.equal(isFullyTraced(chain), false);
});

test("evidence from a paper not linked to the gap is not attributed", () => {
	const other = {
		...paper,
		id: "manual-p2",
		evidence: [evidence("evidence-x")],
	};
	const [chain] = buildTraceChains(
		[paper, other],
		[{ ...gap, evidenceIds: ["evidence-x"] }],
		[],
	);
	assert.equal(chain.evidence.length, 0);
	assert.deepEqual(chain.missingEvidenceIds, ["evidence-x"]);
});
