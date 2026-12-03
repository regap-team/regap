import {
	gapReviewLabel,
	paperSourceUrl,
	type WorkspaceExport,
} from "./research-data.ts";

/** A factual notebook export of recorded work, without generating research claims. */
export function buildResearchReport(workspace: WorkspaceExport): string {
	const lines = [
		"# ReGap research notebook",
		"",
		`Exported: ${workspace.exportedAt}`,
		"",
		"This notebook contains user-recorded evidence and decisions. Candidate questions are not proof of novelty. Illustrative seed records are excluded.",
		"",
		"## Papers",
		"",
	];
	for (const paper of workspace.customPapers) {
		lines.push(
			`### ${paper.title}`,
			"",
			`${paper.authors} (${paper.year}). ${paper.venue}.`,
			"",
			`Record ID: ${paper.id}`,
			`Source: ${paperSourceUrl(paper) ?? "Not recorded"}`,
			`DOI: ${paper.doi ?? "Not recorded"}`,
			"",
		);
		if (paper.provenance)
			lines.push(
				`Metadata: ${paper.provenance.provider}, ${paper.provenance.sourceId}, retrieved ${paper.provenance.retrievedAt}.`,
				"",
			);
		lines.push(
			paper.summary,
			"",
			`Recorded limitation: ${paper.limitation}`,
			"",
		);
		for (const evidence of paper.evidence ?? [])
			lines.push(
				`#### ${evidence.kind} at ${evidence.location}`,
				"",
				`Evidence ID: ${evidence.id}`,
				`Source check: ${evidence.verified ? "Marked checked by user" : "Not checked"}`,
				`Recorded: ${evidence.createdAt}`,
				"",
				...evidence.quote.split("\n").map((line) => `> ${line}`),
				"",
				evidence.note,
				"",
			);
	}
	lines.push("## Candidate gaps and review decisions", "");
	for (const gap of workspace.customGaps) {
		lines.push(
			`### ${gap.title}`,
			"",
			`Record ID: ${gap.id}`,
			`Status: ${gapReviewLabel(gap)}`,
			"",
			gap.description,
			"",
			`Linked paper IDs: ${gap.sourceIds.join(", ")}`,
			`Linked evidence IDs: ${(gap.evidenceIds ?? []).join(", ") || "None"}`,
			`Next check: ${gap.nextStep}`,
			"",
		);
		for (const review of gap.reviews ?? [])
			lines.push(
				`Review recorded ${review.createdAt}: ${review.decision}`,
				`Search query recorded: ${review.query}`,
				`Papers reviewed: ${review.sourceIds.join(", ")}`,
				"",
				review.rationale,
				"",
			);
	}
	lines.push("## Experiment plans", "");
	for (const experiment of workspace.experiments) {
		if (!workspace.customGaps.some((gap) => gap.id === experiment.gapId))
			continue;
		lines.push(
			`### ${experiment.title}`,
			"",
			`Linked gap ID: ${experiment.gapId}`,
			`Status: ${experiment.status}`,
			`Hypothesis: ${experiment.hypothesis}`,
			`Baseline: ${experiment.baseline}`,
			`Metric: ${experiment.metric}`,
			"",
		);
	}
	return `${lines.join("\n")}\n`;
}
