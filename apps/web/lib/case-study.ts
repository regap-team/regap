import type { ExperimentSetup } from "./experiment-setup.ts";
import {
	type Experiment,
	type ExperimentResult,
	predictionFlipped,
	type ResultSummary,
	summarizeResults,
} from "./research-data.ts";
import type { Gap } from "./research-models";

/**
 * The bundled case study: the FGSM × Grad-CAM workspace built by
 * experiments/fgsm-gradcam/build-demo-workspace.mjs, served from public/ so a
 * first-time visitor can open it with one click.
 */
export const CASE_STUDY_URL = "/case-study/regap-demo-workspace.json";

/** What the bundled file holds (a unit test keeps these in step with it). */
export const CASE_STUDY_SUMMARY = {
	question:
		"Do Grad-CAM explanations stay plausible under FGSM attacks on 32×32 images?",
	papers: 2,
	passages: 12,
	gaps: 1,
	experiments: 4,
	results: 80,
} as const;

/** A heatmap SSIM at or above this still reads as "the same explanation". */
export const STEALTHY_SIMILARITY = 0.8;

export type SweepRow = {
	experiment: Experiment;
	attack: string;
	epsilon: number;
	summary: ResultSummary;
};

export type GapSweep = {
	rows: SweepRow[];
	samples: number;
	similarityMetric: string | null;
	/** Samples whose label changed while the heatmap similarity stayed high. */
	stealthy: number;
	/** Samples whose label changed and that have a similarity score. */
	flippedScored: number;
};

function resultsOf(experiments: Experiment[]): ExperimentResult[] {
	return experiments.flatMap((experiment) => experiment.results ?? []);
}

/**
 * The gap the overview is about: the one with the most logged results, then a
 * shortlisted one, then the most recently changed one.
 */
export function pickFocusGap(
	gaps: Gap[],
	experiments: Experiment[],
	savedGapIds: string[],
): Gap | undefined {
	const saved = new Set(savedGapIds);
	const logged = (gap: Gap) =>
		resultsOf(experiments.filter((experiment) => experiment.gapId === gap.id))
			.length;
	const planned = (gap: Gap) =>
		experiments.filter((experiment) => experiment.gapId === gap.id).length;
	return [...gaps].sort(
		(a, b) =>
			logged(b) - logged(a) ||
			planned(b) - planned(a) ||
			Number(saved.has(b.id)) - Number(saved.has(a.id)) ||
			Date.parse(b.updatedAt ?? "0") - Date.parse(a.updatedAt ?? "0"),
	)[0];
}

/** Single attack setting shared by all of an experiment's results, if any. */
function sharedSetting(experiment: Experiment) {
	const results = experiment.results ?? [];
	const first = results[0];
	if (!first) return null;
	return results.every(
		(result) =>
			result.attack === first.attack &&
			Math.abs(result.epsilon - first.epsilon) < 1e-9,
	)
		? { attack: first.attack, epsilon: first.epsilon }
		: null;
}

/** One row per experiment that logged a single attack setting, by budget. */
export function summarizeSweep(experiments: Experiment[]): GapSweep {
	const rows: SweepRow[] = [];
	for (const experiment of experiments) {
		const setting = sharedSetting(experiment);
		if (!setting || !experiment.results?.length) continue;
		rows.push({
			experiment,
			attack: setting.attack,
			epsilon: setting.epsilon,
			summary: summarizeResults(experiment.results),
		});
	}
	rows.sort(
		(a, b) => a.attack.localeCompare(b.attack) || a.epsilon - b.epsilon,
	);
	const results = resultsOf(rows.map((row) => row.experiment));
	const metrics = new Set(
		rows
			.map((row) => row.summary.similarityMetric?.trim().toLowerCase())
			.filter(Boolean),
	);
	const flippedScored = results.filter(
		(result) => predictionFlipped(result) && result.similarity,
	);
	return {
		rows,
		samples: results.length,
		similarityMetric:
			metrics.size === 1
				? (rows.find((row) => row.summary.similarityMetric)?.summary
						.similarityMetric ?? null)
				: null,
		stealthy: flippedScored.filter(
			(result) => (result.similarity?.value ?? 0) >= STEALTHY_SIMILARITY,
		).length,
		flippedScored: flippedScored.length,
	};
}

export type ExamplePair = { experiment: Experiment; result: ExperimentResult };

/**
 * The clearest example for the question: a sample whose label changed while its
 * heatmap stayed most similar. Falls back to any sample with both heatmaps.
 */
export function pickExamplePair(
	experiments: Experiment[],
): ExamplePair | undefined {
	const pairs = experiments.flatMap((experiment) =>
		(experiment.results ?? [])
			.filter((result) => result.original.heatmap && result.perturbed.heatmap)
			.map((result) => ({ experiment, result })),
	);
	const score = ({ result }: ExamplePair) =>
		(predictionFlipped(result) ? 1 : 0) + (result.similarity?.value ?? 0) / 2;
	return pairs.sort((a, b) => score(b) - score(a))[0];
}

/** "ResNet-18 (torchvision, …)" → "ResNet-18"; "FGSM, untargeted, …" → "FGSM". */
function headOf(value: string | undefined): string | undefined {
	const head = value?.split(/\s*[(,;]/)[0]?.trim();
	return head || undefined;
}

/** A short "model · data · explainer · attack" line from a run setup. */
export function setupSummary(setup: ExperimentSetup | undefined): string[] {
	if (!setup) return [];
	const data = [headOf(setup.dataset), headOf(setup.subset)]
		.filter(Boolean)
		.join(", ");
	return [headOf(setup.model), data || undefined, headOf(setup.explainer)]
		.filter((part): part is string => Boolean(part))
		.slice(0, 3);
}
