import { mergeEvidenceChecks } from "./evidence-check.ts";
import { newerSetup } from "./experiment-setup.ts";
import { currentGapReview, type WorkspaceExport } from "./research-data.ts";
import type { Gap, Paper } from "./research-models";
import {
	MAX_COMMENTS,
	MAX_VERSIONS,
	unionTimeline,
} from "./version-history.ts";

export type WorkspaceRecords = Pick<
	WorkspaceExport,
	"customPapers" | "customGaps" | "savedGapIds" | "experiments"
>;

export type MergeReport = {
	papers: { added: number; updated: number };
	passages: { added: number };
	gaps: { added: number; updated: number };
	experiments: { added: number; updated: number };
	results: { added: number };
	shortlisted: { added: number };
};

function unionById<T extends { id: string }>(current: T[], incoming: T[]) {
	const known = new Set(current.map((item) => item.id));
	const added = incoming.filter((item) => !known.has(item.id));
	return { merged: [...current, ...added], added: added.length };
}

function newer(a?: string, b?: string) {
	if (!a) return false;
	if (!b) return true;
	return Date.parse(a) > Date.parse(b);
}

function mergePaper(current: Paper, incoming: Paper) {
	const passages = unionById(current.evidence ?? [], incoming.evidence ?? []);
	const changed =
		passages.added > 0 ||
		(!current.doi && Boolean(incoming.doi)) ||
		(!current.url && Boolean(incoming.url));
	return {
		paper: {
			...current,
			doi: current.doi ?? incoming.doi,
			url: current.url ?? incoming.url,
			...(passages.merged.length ? { evidence: passages.merged } : {}),
		},
		addedPassages: passages.added,
		changed,
	};
}

function mergeGap(current: Gap, incoming: Gap) {
	const base = newer(incoming.updatedAt, current.updatedAt)
		? incoming
		: current;
	const sourceIds = [...new Set([...current.sourceIds, ...incoming.sourceIds])];
	const evidenceIds = [
		...new Set([
			...(current.evidenceIds ?? []),
			...(incoming.evidenceIds ?? []),
		]),
	];
	const reviews = unionById(current.reviews ?? [], incoming.reviews ?? []);
	const history = unionTimeline(
		current.history,
		incoming.history,
		(item) => item.savedAt,
		MAX_VERSIONS,
	);
	const comments = unionTimeline(
		current.comments,
		incoming.comments,
		(item) => item.createdAt,
		MAX_COMMENTS,
	);
	const evidenceChecks = mergeEvidenceChecks(
		current.evidenceChecks,
		incoming.evidenceChecks,
	);
	const merged: Gap = {
		...base,
		...(evidenceChecks ? { evidenceChecks } : {}),
		...(history ? { history } : {}),
		...(comments ? { comments } : {}),
		sourceIds,
		...(evidenceIds.length ? { evidenceIds } : {}),
		...(reviews.merged.length
			? {
					reviews: [...reviews.merged].sort(
						(a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
					),
				}
			: {}),
	};
	// A review of the version that was kept marks the gap as reviewed, even when
	// the review came from the other copy.
	const gap: Gap = currentGapReview(merged)
		? { ...merged, confidence: "Evidence reviewed" }
		: merged;
	const changed =
		base === incoming ||
		sourceIds.length !== current.sourceIds.length ||
		evidenceIds.length !== (current.evidenceIds ?? []).length ||
		reviews.added > 0 ||
		(history?.length ?? 0) !== (current.history?.length ?? 0) ||
		(comments?.length ?? 0) !== (current.comments?.length ?? 0) ||
		JSON.stringify(evidenceChecks ?? []) !==
			JSON.stringify(current.evidenceChecks ?? []);
	return { gap, changed };
}

/**
 * Merge an imported backup into the current workspace without losing either
 * side. Records are matched by ID: new records are added; for records in both,
 * passages, experiment results and gap reviews are combined, a gap's newer
 * edit wins, and nothing that exists only locally is removed.
 */
export function mergeWorkspaces(
	current: WorkspaceRecords,
	incoming: WorkspaceRecords,
): { workspace: WorkspaceRecords; report: MergeReport } {
	const report: MergeReport = {
		papers: { added: 0, updated: 0 },
		passages: { added: 0 },
		gaps: { added: 0, updated: 0 },
		experiments: { added: 0, updated: 0 },
		results: { added: 0 },
		shortlisted: { added: 0 },
	};

	const incomingPapers = new Map(incoming.customPapers.map((p) => [p.id, p]));
	const customPapers = current.customPapers.map((paper) => {
		const other = incomingPapers.get(paper.id);
		if (!other) return paper;
		const merged = mergePaper(paper, other);
		report.passages.added += merged.addedPassages;
		if (merged.changed) report.papers.updated += 1;
		return merged.paper;
	});
	const knownPapers = new Set(customPapers.map((paper) => paper.id));
	for (const paper of incoming.customPapers) {
		if (knownPapers.has(paper.id)) continue;
		customPapers.push(paper);
		report.papers.added += 1;
		report.passages.added += paper.evidence?.length ?? 0;
	}

	const incomingGaps = new Map(incoming.customGaps.map((g) => [g.id, g]));
	const customGaps = current.customGaps.map((gap) => {
		const other = incomingGaps.get(gap.id);
		if (!other) return gap;
		const merged = mergeGap(gap, other);
		if (merged.changed) report.gaps.updated += 1;
		return merged.gap;
	});
	const knownGaps = new Set(customGaps.map((gap) => gap.id));
	for (const gap of incoming.customGaps) {
		if (knownGaps.has(gap.id)) continue;
		customGaps.push(gap);
		report.gaps.added += 1;
	}

	const incomingExperiments = new Map(
		incoming.experiments.map((e) => [e.id, e]),
	);
	const experiments = current.experiments.map((experiment) => {
		const other = incomingExperiments.get(experiment.id);
		if (!other) return experiment;
		const results = unionById(experiment.results ?? [], other.results ?? []);
		const history = unionTimeline(
			experiment.history,
			other.history,
			(item) => item.savedAt,
			MAX_VERSIONS,
		);
		const historyAdded =
			(history?.length ?? 0) !== (experiment.history?.length ?? 0);
		const setup = newerSetup(experiment.setup, other.setup);
		const setupChanged = setup !== experiment.setup;
		if (results.added === 0 && !historyAdded && !setupChanged)
			return experiment;
		report.experiments.updated += 1;
		report.results.added += results.added;
		// The plan text and status follow whichever side saved a version last.
		const latest = history?.at(-1)?.snapshot;
		const otherIsNewer =
			latest !== undefined &&
			other.history?.some((item) => item.snapshot === latest) === true &&
			!experiment.history?.some((item) => item.snapshot === latest);
		return {
			...(otherIsNewer ? other : experiment),
			results: results.merged,
			...(history ? { history } : {}),
			...(setup ? { setup } : {}),
		};
	});
	const knownExperiments = new Set(experiments.map((e) => e.id));
	for (const experiment of incoming.experiments) {
		if (knownExperiments.has(experiment.id)) continue;
		experiments.push(experiment);
		report.experiments.added += 1;
		report.results.added += experiment.results?.length ?? 0;
	}

	const savedGapIds = [...current.savedGapIds];
	for (const id of incoming.savedGapIds) {
		if (savedGapIds.includes(id)) continue;
		savedGapIds.push(id);
		report.shortlisted.added += 1;
	}

	return {
		workspace: { customPapers, customGaps, savedGapIds, experiments },
		report,
	};
}

export function describeMerge(report: MergeReport) {
	const parts: string[] = [];
	const count = (n: number, one: string, many: string) =>
		`${n} ${n === 1 ? one : many}`;
	if (report.papers.added)
		parts.push(count(report.papers.added, "new paper", "new papers"));
	if (report.passages.added)
		parts.push(count(report.passages.added, "passage", "passages"));
	if (report.gaps.added)
		parts.push(count(report.gaps.added, "new gap", "new gaps"));
	if (report.experiments.added)
		parts.push(
			count(report.experiments.added, "new experiment", "new experiments"),
		);
	if (report.results.added)
		parts.push(count(report.results.added, "result", "results"));
	const updated =
		report.papers.updated + report.gaps.updated + report.experiments.updated;
	if (updated)
		parts.push(
			count(updated, "existing record updated", "existing records updated"),
		);
	return parts.length
		? `Merged ${parts.join(", ")}.`
		: "Nothing new: every record in this backup is already in your workspace.";
}
