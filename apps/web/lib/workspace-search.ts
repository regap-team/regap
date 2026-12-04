import type { Experiment } from "./research-data.ts";
import type { Evidence, Gap, Paper } from "./research-models";

export type SearchHit =
	| { kind: "paper"; id: string; title: string; detail: string }
	| {
			kind: "evidence";
			id: string;
			paperId: string;
			title: string;
			detail: string;
			evidenceKind: Evidence["kind"];
	  }
	| { kind: "gap"; id: string; title: string; detail: string }
	| { kind: "experiment"; id: string; title: string; detail: string };

export type SearchResults = {
	papers: SearchHit[];
	evidence: SearchHit[];
	gaps: SearchHit[];
	experiments: SearchHit[];
	total: number;
};

/** Lower-case and strip accents so "Abdukhamidov" also matches "abdukhamidov". */
export function normalizeText(text: string) {
	return text.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function tokens(query: string) {
	return normalizeText(query).split(/\s+/).filter(Boolean);
}

function matches(haystack: string, terms: string[]) {
	const text = normalizeText(haystack);
	return terms.every((term) => text.includes(term));
}

/** A short window of text around the first matched term. */
export function snippet(text: string, query: string, radius = 60) {
	const clean = text.replace(/\s+/g, " ").trim();
	const terms = tokens(query);
	const lower = normalizeText(clean);
	const at = Math.min(
		...terms.map((term) => lower.indexOf(term)).filter((index) => index >= 0),
	);
	if (!Number.isFinite(at) || clean.length <= radius * 2) return clean;
	const start = Math.max(0, at - radius);
	const end = Math.min(clean.length, at + radius);
	return `${start > 0 ? "…" : ""}${clean.slice(start, end)}${end < clean.length ? "…" : ""}`;
}

/**
 * Search papers, quoted passages, gaps and experiments at once. Every term in
 * the query must appear (in any field of the record), case and accents ignored.
 */
export function searchWorkspace(
	data: { papers: Paper[]; gaps: Gap[]; experiments: Experiment[] },
	query: string,
	limit = 6,
): SearchResults {
	const terms = tokens(query);
	const empty = {
		papers: [],
		evidence: [],
		gaps: [],
		experiments: [],
		total: 0,
	};
	if (terms.length === 0) return empty;

	const papers: SearchHit[] = [];
	const evidence: SearchHit[] = [];
	for (const paper of data.papers) {
		const fields = `${paper.title} ${paper.authors} ${paper.venue} ${paper.year} ${paper.summary} ${paper.doi ?? ""}`;
		if (matches(fields, terms))
			papers.push({
				kind: "paper",
				id: paper.id,
				title: paper.title,
				detail: `${paper.authors.split(",")[0]?.trim() ?? ""}${paper.authors.includes(",") ? " et al." : ""} · ${paper.year}`,
			});
		for (const item of paper.evidence ?? []) {
			if (
				matches(
					`${item.quote} ${item.note} ${item.location} ${item.kind} ${paper.title} ${paper.authors}`,
					terms,
				)
			)
				evidence.push({
					kind: "evidence",
					id: item.id,
					paperId: paper.id,
					title: snippet(item.quote, query),
					detail: `${item.location} · ${paper.title}`,
					evidenceKind: item.kind,
				});
		}
	}

	const gaps: SearchHit[] = data.gaps
		.filter((gap) =>
			matches(`${gap.title} ${gap.description} ${gap.nextStep}`, terms),
		)
		.map((gap) => ({
			kind: "gap",
			id: gap.id,
			title: gap.title,
			detail: snippet(gap.description, query),
		}));

	const experiments: SearchHit[] = data.experiments
		.filter((experiment) =>
			matches(
				`${experiment.title} ${experiment.hypothesis} ${experiment.baseline} ${experiment.metric} ${(experiment.results ?? []).map((result) => `${result.sampleId} ${result.trueLabel} ${result.original.predictedLabel} ${result.perturbed.predictedLabel}`).join(" ")}`,
				terms,
			),
		)
		.map((experiment) => ({
			kind: "experiment",
			id: experiment.id,
			title: experiment.title,
			detail: snippet(experiment.hypothesis, query),
		}));

	return {
		papers: papers.slice(0, limit),
		evidence: evidence.slice(0, limit),
		gaps: gaps.slice(0, limit),
		experiments: experiments.slice(0, limit),
		total: papers.length + evidence.length + gaps.length + experiments.length,
	};
}
