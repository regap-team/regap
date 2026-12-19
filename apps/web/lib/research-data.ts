import { isEvidenceCheckList } from "./evidence-check.ts";
import { type ExperimentSetup, isExperimentSetup } from "./experiment-setup.ts";
import type { Evidence, Gap, GapReview, Paper } from "./research-models";
import {
	type ExperimentVersion,
	isCommentList,
	isExperimentVersion,
	isGapVersion,
	isVersionList,
} from "./version-history.ts";

export type ExperimentStatus = "planned" | "in-progress" | "complete";

export type Experiment = {
	id: string;
	gapId: string;
	title: string;
	hypothesis: string;
	baseline: string;
	metric: string;
	status: ExperimentStatus;
	createdAt: string;
	/** Recorded outcomes for clean vs. adversarially perturbed inputs (export v3+). */
	results?: ExperimentResult[];
	/** Saved versions of the plan, oldest first (see lib/version-history). */
	history?: ExperimentVersion[];
	/** How the run was produced, for reproducing it (see lib/experiment-setup). */
	setup?: ExperimentSetup;
};

/** What the model produced for one input condition (clean or perturbed). */
export type ConditionOutcome = {
	predictedLabel: string;
	/** Softmax probability of the predicted class, 0–1. */
	confidence: number;
	/** Grad-CAM overlay as a downscaled PNG/JPEG/WebP data URL. */
	heatmap?: string;
	/** The input image itself (clean or perturbed), as a small data URL. */
	image?: string;
};

export type ExperimentResult = {
	id: string;
	/** e.g. "CIFAR-10 test #1042". */
	sampleId: string;
	trueLabel: string;
	/** Perturbation method, e.g. "FGSM". */
	attack: string;
	/** L∞ budget, stored in pixel units on the 0–1 scale (8/255 ≈ 0.0314). */
	epsilon: number;
	original: ConditionOutcome;
	perturbed: ConditionOutcome;
	/** Optional explanation-stability score between the two heatmaps. */
	similarity?: { metric: string; value: number };
	notes: string;
	recordedAt: string;
};

export const WORKSPACE_EXPORT_VERSION = 3;
export const MAX_RESULTS_PER_EXPERIMENT = 50;
export const MAX_HEATMAP_DATA_URL_LENGTH = 400_000;

export type WorkspaceExport = {
	format: "regap-local-export";
	version: 1 | 2 | 3;
	exportedAt: string;
	customPapers: Paper[];
	customGaps: Gap[];
	savedGapIds: string[];
	experiments: Experiment[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasText(value: unknown, maxLength = 2000): value is string {
	return (
		typeof value === "string" &&
		value.trim().length > 0 &&
		value.length <= maxLength
	);
}

function hasOptionalText(value: unknown, maxLength = 2000): boolean {
	return (
		value === undefined ||
		(typeof value === "string" && value.length <= maxLength)
	);
}

function hasUniqueIds(items: Array<{ id: string }>): boolean {
	return new Set(items.map((item) => item.id)).size === items.length;
}

export function isUserPaper(paper: Pick<Paper, "id">): boolean {
	return paper.id.startsWith("manual-") || paper.id.startsWith("imported-");
}

export function currentGapReview(gap: Gap): GapReview | undefined {
	const latest = gap.reviews?.at(-1);
	return latest &&
		(!gap.updatedAt ||
			Date.parse(latest.createdAt) >= Date.parse(gap.updatedAt))
		? latest
		: undefined;
}

export function gapReviewLabel(gap: Gap): string {
	const review = currentGapReview(gap);
	if (review?.decision === "reject") return "Rejected after review";
	if (review?.decision === "revise") return "Revision required";
	if (review?.decision === "retain") return "Retained for investigation";
	return "Needs validation";
}

function isTimestamp(value: unknown): value is string {
	return hasText(value, 50) && !Number.isNaN(Date.parse(value));
}

function isIdList(value: unknown): value is string[] {
	return (
		Array.isArray(value) &&
		value.length <= 1000 &&
		value.every((id) => hasText(id, 150)) &&
		new Set(value).size === value.length
	);
}

export function isEvidence(value: unknown): value is Evidence {
	if (!isRecord(value)) return false;
	return (
		hasText(value.id, 150) &&
		value.id.startsWith("evidence-") &&
		["claim", "limitation", "method", "result"].includes(String(value.kind)) &&
		hasText(value.quote, 5000) &&
		hasText(value.location, 200) &&
		hasOptionalText(value.note, 2000) &&
		typeof value.note === "string" &&
		typeof value.verified === "boolean" &&
		isTimestamp(value.createdAt)
	);
}

export function isGapReview(value: unknown): value is GapReview {
	if (!isRecord(value)) return false;
	return (
		hasText(value.id, 150) &&
		value.id.startsWith("review-") &&
		["retain", "revise", "reject"].includes(String(value.decision)) &&
		hasText(value.query, 300) &&
		hasText(value.rationale, 3000) &&
		isIdList(value.sourceIds) &&
		value.sourceIds.length > 0 &&
		isTimestamp(value.createdAt)
	);
}

export function isHttpUrl(value: string): boolean {
	try {
		const url = new URL(value);
		return url.protocol === "https:" || url.protocol === "http:";
	} catch {
		return false;
	}
}

export function doiUrl(doi: string): string | null {
	const trimmed = doi.trim();
	if (!/^10\.\d{4,9}\/\S+$/i.test(trimmed) || trimmed.length > 300) return null;

	const segments = trimmed.split("/");
	return `https://doi.org/${segments.map(encodeURIComponent).join("/")}`;
}

export function paperSourceUrl(paper: Paper): string | null {
	if (paper.url && isHttpUrl(paper.url)) return paper.url;
	return paper.doi ? doiUrl(paper.doi) : null;
}

function isPaperProvenance(value: unknown): boolean {
	if (
		!isRecord(value) ||
		!hasText(value.sourceId, 1200) ||
		!isTimestamp(value.retrievedAt)
	)
		return false;
	if (value.provider === "OpenAlex")
		return /^https:\/\/openalex\.org\/W\d+$/.test(value.sourceId);
	if (
		value.provider === "Crossref" &&
		value.sourceId.startsWith("https://doi.org/")
	) {
		try {
			return (
				doiUrl(
					decodeURIComponent(value.sourceId.slice("https://doi.org/".length)),
				) !== null
			);
		} catch {
			return false;
		}
	}
	return false;
}

export function isPaper(value: unknown): value is Paper {
	if (!isRecord(value)) return false;
	return (
		hasText(value.id, 150) &&
		isUserPaper({ id: value.id }) &&
		hasText(value.title, 300) &&
		hasText(value.authors, 500) &&
		typeof value.year === "number" &&
		Number.isInteger(value.year) &&
		(value.year as number) >= 1900 &&
		(value.year as number) <= 2100 &&
		hasText(value.venue, 300) &&
		hasText(value.summary, 10000) &&
		hasText(value.limitation, 2000) &&
		hasOptionalText(value.doi, 300) &&
		hasOptionalText(value.url, 1200) &&
		(value.url === undefined ||
			(typeof value.url === "string" && isHttpUrl(value.url))) &&
		(value.provenance === undefined || isPaperProvenance(value.provenance)) &&
		(value.evidence === undefined ||
			(Array.isArray(value.evidence) &&
				value.evidence.length <= 100 &&
				value.evidence.every(isEvidence) &&
				hasUniqueIds(value.evidence)))
	);
}

export function isGap(value: unknown): value is Gap {
	if (!isRecord(value)) return false;
	return (
		hasText(value.id, 150) &&
		value.id.startsWith("gap-custom-") &&
		hasText(value.title, 200) &&
		hasText(value.description, 1500) &&
		hasText(value.nextStep, 1000) &&
		(value.confidence === "Needs validation" ||
			value.confidence === "Evidence reviewed") &&
		Array.isArray(value.sourceIds) &&
		value.sourceIds.length <= 1000 &&
		value.sourceIds.every((id: unknown) => hasText(id, 150)) &&
		new Set(value.sourceIds).size === value.sourceIds.length &&
		(value.evidenceIds === undefined || isIdList(value.evidenceIds)) &&
		(value.reviews === undefined ||
			(Array.isArray(value.reviews) &&
				value.reviews.length <= 100 &&
				value.reviews.every(isGapReview) &&
				hasUniqueIds(value.reviews))) &&
		(value.updatedAt === undefined || isTimestamp(value.updatedAt)) &&
		isVersionList(value.history, isGapVersion) &&
		isCommentList(value.comments) &&
		isEvidenceCheckList(value.evidenceChecks)
	);
}

function isHeatmapDataUrl(value: unknown): value is string {
	return (
		typeof value === "string" &&
		value.length <= MAX_HEATMAP_DATA_URL_LENGTH &&
		/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(value)
	);
}

function isUnitInterval(value: unknown): value is number {
	return (
		typeof value === "number" &&
		Number.isFinite(value) &&
		value >= 0 &&
		value <= 1
	);
}

export function isConditionOutcome(value: unknown): value is ConditionOutcome {
	if (!isRecord(value)) return false;
	return (
		hasText(value.predictedLabel, 120) &&
		isUnitInterval(value.confidence) &&
		(value.heatmap === undefined || isHeatmapDataUrl(value.heatmap)) &&
		(value.image === undefined || isHeatmapDataUrl(value.image))
	);
}

export function isExperimentResult(value: unknown): value is ExperimentResult {
	if (!isRecord(value)) return false;
	return (
		hasText(value.id, 150) &&
		value.id.startsWith("result-") &&
		hasText(value.sampleId, 200) &&
		hasText(value.trueLabel, 120) &&
		hasText(value.attack, 80) &&
		isUnitInterval(value.epsilon) &&
		isConditionOutcome(value.original) &&
		isConditionOutcome(value.perturbed) &&
		(value.similarity === undefined ||
			(isRecord(value.similarity) &&
				hasText(value.similarity.metric, 80) &&
				typeof value.similarity.value === "number" &&
				Number.isFinite(value.similarity.value) &&
				Math.abs(value.similarity.value) <= 1_000_000)) &&
		typeof value.notes === "string" &&
		value.notes.length <= 3000 &&
		isTimestamp(value.recordedAt)
	);
}

export type ResultsFileImport = {
	results: ExperimentResult[];
	/** Results whose id is already recorded on the experiment. */
	skipped: number;
};

/**
 * Parse a results file produced by an experiment script (for example
 * `experiments/fgsm-gradcam`) for appending to one experiment. Accepts a bare
 * `ExperimentResult[]` or `{ results: ExperimentResult[] }`.
 */
export function parseResultsFile(
	input: unknown,
	existing: ExperimentResult[] = [],
): ResultsFileImport {
	const list = Array.isArray(input)
		? input
		: isRecord(input) && Array.isArray(input.results)
			? input.results
			: null;
	if (!list || list.length === 0)
		throw new Error("This file does not contain any experiment results.");
	if (list.length > MAX_RESULTS_PER_EXPERIMENT)
		throw new Error(
			`A results file can hold up to ${MAX_RESULTS_PER_EXPERIMENT} results.`,
		);
	const invalid = list.findIndex((item) => !isExperimentResult(item));
	if (invalid !== -1)
		throw new Error(`Result ${invalid + 1} in this file is not valid.`);
	const results = list as ExperimentResult[];
	if (!hasUniqueIds(results))
		throw new Error("This file contains duplicate result IDs.");
	const known = new Set(existing.map((result) => result.id));
	const fresh = results.filter((result) => !known.has(result.id));
	if (existing.length + fresh.length > MAX_RESULTS_PER_EXPERIMENT)
		throw new Error(
			`Each experiment holds up to ${MAX_RESULTS_PER_EXPERIMENT} results; ${MAX_RESULTS_PER_EXPERIMENT - existing.length} more fit here.`,
		);
	return { results: fresh, skipped: results.length - fresh.length };
}

export type ResultSummary = {
	samples: number;
	/** Share of samples whose predicted label changed under perturbation. */
	flipRate: number;
	/** Mean (perturbed − original) confidence, in probability units. */
	meanConfidenceShift: number;
	/** Mean similarity score where recorded, with the metric name if all agree. */
	meanSimilarity: number | null;
	similarityMetric: string | null;
};

export function predictionFlipped(result: ExperimentResult): boolean {
	return (
		result.original.predictedLabel.trim().toLowerCase() !==
		result.perturbed.predictedLabel.trim().toLowerCase()
	);
}

export function summarizeResults(results: ExperimentResult[]): ResultSummary {
	const samples = results.length;
	if (samples === 0)
		return {
			samples,
			flipRate: 0,
			meanConfidenceShift: 0,
			meanSimilarity: null,
			similarityMetric: null,
		};
	const scored = results.filter((result) => result.similarity);
	const metrics = new Set(
		scored.map((result) => result.similarity?.metric.trim().toLowerCase()),
	);
	const sameMetric = scored.length > 0 && metrics.size === 1;
	return {
		samples,
		flipRate: results.filter(predictionFlipped).length / samples,
		meanConfidenceShift:
			results.reduce(
				(sum, result) =>
					sum + result.perturbed.confidence - result.original.confidence,
				0,
			) / samples,
		meanSimilarity: sameMetric
			? scored.reduce(
					(sum, result) => sum + (result.similarity?.value ?? 0),
					0,
				) / scored.length
			: null,
		similarityMetric: sameMetric
			? (scored[0]?.similarity?.metric ?? null)
			: null,
	};
}

export function isExperiment(value: unknown): value is Experiment {
	if (!isRecord(value)) return false;
	return (
		hasText(value.id, 150) &&
		value.id.startsWith("experiment-") &&
		hasText(value.gapId, 150) &&
		hasText(value.title, 300) &&
		hasText(value.hypothesis, 2000) &&
		hasText(value.baseline, 1000) &&
		hasText(value.metric, 1000) &&
		(value.status === "planned" ||
			value.status === "in-progress" ||
			value.status === "complete") &&
		hasText(value.createdAt, 50) &&
		!Number.isNaN(Date.parse(value.createdAt)) &&
		(value.results === undefined ||
			(Array.isArray(value.results) &&
				value.results.length <= MAX_RESULTS_PER_EXPERIMENT &&
				value.results.every(isExperimentResult) &&
				hasUniqueIds(value.results))) &&
		isVersionList(value.history, isExperimentVersion) &&
		(value.setup === undefined || isExperimentSetup(value.setup))
	);
}

export function isPaperList(value: unknown): value is Paper[] {
	return (
		Array.isArray(value) &&
		value.length <= 1000 &&
		value.every(isPaper) &&
		hasUniqueIds(value)
	);
}

export function isGapList(value: unknown): value is Gap[] {
	return (
		Array.isArray(value) &&
		value.length <= 1000 &&
		value.every(isGap) &&
		hasUniqueIds(value)
	);
}

export function isExperimentList(value: unknown): value is Experiment[] {
	return (
		Array.isArray(value) &&
		value.length <= 2000 &&
		value.every(isExperiment) &&
		hasUniqueIds(value)
	);
}

export function isSavedIdList(value: unknown): value is string[] {
	return (
		Array.isArray(value) &&
		value.length <= 2000 &&
		value.every((id: unknown) => hasText(id, 150)) &&
		new Set(value).size === value.length
	);
}

export function isAppearance(value: unknown): value is "light" | "dark" {
	return value === "light" || value === "dark";
}

export function parseWorkspaceExport(
	input: unknown,
	builtInPaperIds: string[] = [],
	builtInGapIds: string[] = [],
): WorkspaceExport {
	if (
		!isRecord(input) ||
		input.format !== "regap-local-export" ||
		(input.version !== 1 && input.version !== 2 && input.version !== 3) ||
		!hasText(input.exportedAt, 50) ||
		!isPaperList(input.customPapers) ||
		!isGapList(input.customGaps) ||
		!isSavedIdList(input.savedGapIds) ||
		!isExperimentList(input.experiments)
	) {
		throw new Error("This is not a valid Re:Gap version 1, 2 or 3 backup.");
	}

	const paperIds = new Set([
		...builtInPaperIds,
		...input.customPapers.map((paper) => paper.id),
	]);
	const gapIds = new Set([
		...builtInGapIds,
		...input.customGaps.map((gap) => gap.id),
	]);

	if (
		input.customGaps.some((gap) =>
			gap.sourceIds.some((sourceId) => !paperIds.has(sourceId)),
		)
	) {
		throw new Error("The backup contains a research gap with a missing paper.");
	}
	if (input.experiments.some((experiment) => !gapIds.has(experiment.gapId))) {
		throw new Error("The backup contains an experiment with a missing gap.");
	}
	if (input.savedGapIds.some((id) => !gapIds.has(id))) {
		throw new Error("The backup references a missing shortlisted gap.");
	}
	const evidenceIds = input.customPapers.flatMap(
		(paper) => paper.evidence ?? [],
	);
	if (!hasUniqueIds(evidenceIds))
		throw new Error("The backup contains duplicate evidence IDs.");
	for (const gap of input.customGaps) {
		const linkedEvidence = new Set(
			input.customPapers
				.filter((paper) => gap.sourceIds.includes(paper.id))
				.flatMap((paper) =>
					(paper.evidence ?? []).map((evidence) => evidence.id),
				),
		);
		if ((gap.evidenceIds ?? []).some((id) => !linkedEvidence.has(id)))
			throw new Error(
				"The backup contains a gap with missing or unrelated evidence.",
			);
		if (
			(gap.reviews ?? []).some((review) =>
				review.sourceIds.some((id) => !paperIds.has(id)),
			)
		)
			throw new Error("The backup contains a review with a missing paper.");
	}

	return input as WorkspaceExport;
}

export function isBooleanSetting(value: unknown): value is boolean {
	return typeof value === "boolean";
}

/**
 * Chooses which built-in sample records stay visible.
 *
 * With samples shown, every sample is visible. With samples hidden, a sample
 * stays visible only while the user's own records still point at it (a gap's
 * source papers or review sources, a shortlisted gap, or an experiment's gap),
 * so hiding samples never leaves a saved link dangling. Nothing is deleted:
 * turning samples back on restores every record.
 */
export function selectVisibleSamples<
	P extends { id: string },
	G extends Gap,
>(options: {
	showSamples: boolean;
	samplePapers: P[];
	sampleGaps: G[];
	customGaps: Gap[];
	savedGapIds: string[];
	experiments: Array<Pick<Experiment, "gapId">>;
}): { papers: P[]; gaps: G[] } {
	const { showSamples, samplePapers, sampleGaps } = options;
	if (showSamples) return { papers: samplePapers, gaps: sampleGaps };

	const keptGapIds = new Set([
		...options.savedGapIds,
		...options.experiments.map((experiment) => experiment.gapId),
	]);
	const gaps = sampleGaps.filter((gap) => keptGapIds.has(gap.id));

	const keptPaperIds = new Set<string>();
	for (const gap of [...options.customGaps, ...gaps]) {
		for (const id of gap.sourceIds) keptPaperIds.add(id);
		for (const review of gap.reviews ?? [])
			for (const id of review.sourceIds) keptPaperIds.add(id);
	}
	const papers = samplePapers.filter((paper) => keptPaperIds.has(paper.id));

	return { papers, gaps };
}
