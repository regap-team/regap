import type { Experiment } from "./research-data";
import type { Evidence, Gap, Paper } from "./research-models";

const placeholderAuthors = new Set([
	"unknown authors",
	"authors not supplied",
	"demo authors",
]);

/** Splits a free-text author field into individual names. */
export function splitAuthors(authors: string): string[] {
	const value = authors.trim();
	if (!value) return [];
	// "Surname, Given; Surname, Given" is the common manual citation format.
	const parts = value.includes(";")
		? value.split(";")
		: value.split(/,\s*|\s+and\s+|\s*&\s*/i);
	return parts.map((part) => part.trim()).filter(Boolean);
}

function surname(name: string): string {
	if (name.includes(",")) return name.split(",")[0]?.trim() || name;
	const tokens = name.split(/\s+/).filter(Boolean);
	return tokens.at(-1) ?? name;
}

/** Short in-text citation author label, e.g. "Abuhmed et al.". */
export function citationAuthor(authors: string): string {
	if (placeholderAuthors.has(authors.trim().toLowerCase()))
		return authors.trim() || "Unknown authors";
	const names = splitAuthors(authors);
	if (names.length === 0) return "Unknown authors";
	const first = surname(names[0] as string);
	if (names.length === 1) return first;
	if (names.length === 2) return `${first} & ${surname(names[1] as string)}`;
	return `${first} et al.`;
}

/** Full in-text citation, e.g. "Abuhmed et al., 2024". */
export function citationLabel(paper: Pick<Paper, "authors" | "year">): string {
	return `${citationAuthor(paper.authors)}, ${paper.year}`;
}

export const evidenceKindLabels: Record<Evidence["kind"], string> = {
	claim: "Claim",
	limitation: "Limitation",
	method: "Method",
	result: "Result",
};

export type LinkedEvidence = { evidence: Evidence; paper: Paper };

export type TraceStage = "paper" | "evidence" | "gap" | "experiment";

export type TraceChain = {
	gap: Gap;
	papers: Paper[];
	evidence: LinkedEvidence[];
	experiments: Experiment[];
	/** IDs stored on the gap that no longer resolve to a record. */
	missingPaperIds: string[];
	missingEvidenceIds: string[];
	/** Stages of Paper → Evidence → Gap → Experiment that have a record. */
	completeStages: TraceStage[];
	verifiedEvidenceCount: number;
};

/**
 * Resolves the stored ID links (gap.sourceIds, gap.evidenceIds,
 * experiment.gapId) into one Paper → Evidence → Gap → Experiment chain per gap.
 */
export function buildTraceChains(
	papers: Paper[],
	gaps: Gap[],
	experiments: Experiment[],
): TraceChain[] {
	const paperById = new Map(papers.map((paper) => [paper.id, paper]));
	return gaps.map((gap) => {
		const linkedPapers: Paper[] = [];
		const missingPaperIds: string[] = [];
		for (const id of gap.sourceIds) {
			const paper = paperById.get(id);
			if (paper) linkedPapers.push(paper);
			else missingPaperIds.push(id);
		}
		const evidenceById = new Map<string, LinkedEvidence>();
		for (const paper of linkedPapers)
			for (const evidence of paper.evidence ?? [])
				evidenceById.set(evidence.id, { evidence, paper });
		const linkedEvidence: LinkedEvidence[] = [];
		const missingEvidenceIds: string[] = [];
		for (const id of gap.evidenceIds ?? []) {
			const item = evidenceById.get(id);
			if (item) linkedEvidence.push(item);
			else missingEvidenceIds.push(id);
		}
		const linkedExperiments = experiments.filter(
			(experiment) => experiment.gapId === gap.id,
		);
		const completeStages: TraceStage[] = [];
		if (linkedPapers.length) completeStages.push("paper");
		if (linkedEvidence.length) completeStages.push("evidence");
		completeStages.push("gap");
		if (linkedExperiments.length) completeStages.push("experiment");
		return {
			gap,
			papers: linkedPapers,
			evidence: linkedEvidence,
			experiments: linkedExperiments,
			missingPaperIds,
			missingEvidenceIds,
			completeStages,
			verifiedEvidenceCount: linkedEvidence.filter(
				(item) => item.evidence.verified,
			).length,
		};
	});
}

/** True when every stage has at least one linked record. */
export function isFullyTraced(chain: TraceChain): boolean {
	return chain.completeStages.length === 4;
}
