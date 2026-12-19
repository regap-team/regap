import {
	type ExperimentResult,
	isExperimentResult,
	MAX_RESULTS_PER_EXPERIMENT,
	predictionFlipped,
} from "./research-data.ts";

/** Accept "8/255", "0.031" or "8" (treated as /255 when above 1). */
export function parseEpsilon(raw: string): number | null {
	const text = raw.trim();
	if (!text) return null;
	const fraction = text.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
	const value = fraction
		? Number(fraction[1]) / Number(fraction[2])
		: Number(text) > 1
			? Number(text) / 255
			: Number(text);
	return Number.isFinite(value) && value >= 0 && value <= 1 ? value : null;
}

/** Show ε the way robustness papers report it: as a fraction of 255 when it is one. */
export function formatEpsilon(value: number) {
	const scaled = value * 255;
	return Math.abs(scaled - Math.round(scaled)) < 1e-3
		? `${Math.round(scaled)}/255`
		: value.toFixed(4);
}

/** The budgets an experiment's results were logged at, e.g. "8/255" or "4/255, 8/255". */
export function epsilonSummary(
	results: Array<Pick<ExperimentResult, "epsilon">>,
): string | undefined {
	const labels = [
		...new Set(
			results
				.map((result) => result.epsilon)
				.sort((a, b) => a - b)
				.map(formatEpsilon),
		),
	];
	return labels.length ? labels.join(", ") : undefined;
}

/** RFC 4180 CSV: quoted fields, doubled quotes, CRLF or LF line ends. */
export function parseCsv(text: string): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let field = "";
	let quoted = false;
	const input = text.replace(/^﻿/, "");
	for (let i = 0; i < input.length; i++) {
		const char = input[i];
		if (quoted) {
			if (char === '"' && input[i + 1] === '"') {
				field += '"';
				i++;
			} else if (char === '"') quoted = false;
			else field += char;
		} else if (char === '"' && field === "") quoted = true;
		else if (char === ",") {
			row.push(field);
			field = "";
		} else if (char === "\n" || char === "\r") {
			if (char === "\r" && input[i + 1] === "\n") i++;
			row.push(field);
			if (row.some((cell) => cell.trim() !== "")) rows.push(row);
			row = [];
			field = "";
		} else field += char;
	}
	row.push(field);
	if (row.some((cell) => cell.trim() !== "")) rows.push(row);
	return rows;
}

const COLUMNS = {
	sampleId: ["sample_id", "sample", "sampleid", "image_id", "index", "id"],
	trueLabel: ["true_label", "label", "truelabel", "ground_truth", "target"],
	attack: ["attack", "perturbation", "method"],
	epsilon: ["epsilon", "eps", "budget"],
	originalLabel: [
		"original_label",
		"clean_label",
		"clean_prediction",
		"clean_pred",
		"original_prediction",
	],
	originalConfidence: [
		"original_confidence",
		"clean_confidence",
		"clean_conf",
		"original_conf",
	],
	perturbedLabel: [
		"perturbed_label",
		"adversarial_label",
		"adv_label",
		"adv_prediction",
		"adv_pred",
		"perturbed_prediction",
	],
	perturbedConfidence: [
		"perturbed_confidence",
		"adversarial_confidence",
		"adv_confidence",
		"adv_conf",
		"perturbed_conf",
	],
	similarity: ["similarity", "cam_ssim", "ssim", "heatmap_similarity"],
	similarityMetric: ["similarity_metric", "metric"],
	notes: ["notes", "note", "comment"],
} as const;

type Column = keyof typeof COLUMNS;

export const RESULTS_CSV_TEMPLATE = `sample_id,true_label,attack,epsilon,original_label,original_confidence,perturbed_label,perturbed_confidence,similarity,similarity_metric,notes
CIFAR-10 test #1042,cat,FGSM,8/255,cat,0.91,dog,0.64,0.83,SSIM,
CIFAR-10 test #2210,ship,FGSM,8/255,ship,0.97,ship,0.88,0.95,SSIM,
`;

function slug(value: string) {
	return (
		value
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-|-$/g, "")
			.slice(0, 80) || "sample"
	);
}

/** A stable ID, so importing the same file again is recognised as a duplicate. */
export function resultId(sampleId: string, attack: string, epsilon: number) {
	return `result-${slug(attack)}-${Math.round(epsilon * 255 * 1000) / 1000}-${slug(sampleId)}`.replace(
		/\./g,
		"_",
	);
}

function confidence(raw: string): number | null {
	const text = raw.trim().replace(/%$/, "");
	if (!text) return null;
	let value = Number(text);
	if (!Number.isFinite(value)) return null;
	if (raw.trim().endsWith("%") || value > 1) value /= 100;
	return value >= 0 && value <= 1 ? value : null;
}

/**
 * Turn a per-sample CSV (one row per image) into experiment results. Column
 * names are matched case-insensitively and common aliases are accepted, so a
 * pandas `to_csv` from an attack script usually imports unchanged.
 */
export function resultsFromCsv(
	text: string,
	now = new Date().toISOString(),
): ExperimentResult[] {
	const rows = parseCsv(text);
	const header = rows[0]?.map((cell) =>
		cell
			.trim()
			.toLowerCase()
			.replace(/[\s-]+/g, "_"),
	);
	if (!header || rows.length < 2)
		throw new Error("This CSV has no result rows under its header.");
	const index = {} as Record<Column, number>;
	for (const [key, names] of Object.entries(COLUMNS) as Array<
		[Column, readonly string[]]
	>)
		index[key] = header.findIndex((cell) => names.includes(cell));
	const required: Column[] = [
		"sampleId",
		"originalLabel",
		"originalConfidence",
		"perturbedLabel",
		"perturbedConfidence",
	];
	const missing = required.filter((key) => index[key] === -1);
	if (missing.length)
		throw new Error(
			`This CSV is missing the column${missing.length === 1 ? "" : "s"} ${missing
				.map((key) => COLUMNS[key][0])
				.join(", ")}. Download the template to see the expected header.`,
		);
	const metricFromHeader =
		index.similarity === -1
			? null
			: /ssim/.test(header[index.similarity] ?? "")
				? "SSIM"
				: "Similarity";

	return rows.slice(1).map((row, rowIndex) => {
		const cell = (key: Column) =>
			index[key] === -1 ? "" : (row[index[key]] ?? "").trim();
		const line = rowIndex + 2;
		const epsilon = cell("epsilon") ? parseEpsilon(cell("epsilon")) : 0;
		if (epsilon === null)
			throw new Error(`Row ${line}: ε must look like 8/255 or 0.031.`);
		const originalConfidence = confidence(cell("originalConfidence"));
		const perturbedConfidence = confidence(cell("perturbedConfidence"));
		if (originalConfidence === null || perturbedConfidence === null)
			throw new Error(`Row ${line}: confidence must be between 0 and 1.`);
		const attack = cell("attack") || "FGSM";
		const sampleId = cell("sampleId");
		const similarityText = cell("similarity");
		const similarity = similarityText ? Number(similarityText) : null;
		if (similarity !== null && !Number.isFinite(similarity))
			throw new Error(`Row ${line}: similarity must be a number.`);
		const result: ExperimentResult = {
			id: resultId(sampleId, attack, epsilon),
			sampleId,
			trueLabel: cell("trueLabel") || cell("originalLabel"),
			attack,
			epsilon,
			original: {
				predictedLabel: cell("originalLabel"),
				confidence: originalConfidence,
			},
			perturbed: {
				predictedLabel: cell("perturbedLabel"),
				confidence: perturbedConfidence,
			},
			...(similarity !== null
				? {
						similarity: {
							metric:
								cell("similarityMetric") || metricFromHeader || "Similarity",
							value: similarity,
						},
					}
				: {}),
			notes: cell("notes"),
			recordedAt: now,
		};
		if (!isExperimentResult(result))
			throw new Error(`Row ${line} is incomplete or has values out of range.`);
		return result;
	});
}

/** Read one results file, JSON (exported results) or CSV (one row per sample). */
export function resultsFromFile(
	name: string,
	text: string,
): ExperimentResult[] {
	const looksJson = /\.json$/i.test(name) || /^\s*[[{]/.test(text);
	if (!looksJson) return resultsFromCsv(text);
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch {
		throw new Error(`${name} is not valid JSON.`);
	}
	const list = Array.isArray(data)
		? data
		: data &&
				typeof data === "object" &&
				Array.isArray((data as { results?: unknown }).results)
			? (data as { results: unknown[] }).results
			: null;
	if (!list) throw new Error(`${name} does not contain a results list.`);
	const bad = list.findIndex((item) => !isExperimentResult(item));
	if (bad !== -1) throw new Error(`Result ${bad + 1} in ${name} is not valid.`);
	return list as ExperimentResult[];
}

export type ResultRun = {
	key: string;
	attack: string;
	epsilon: number;
	results: ExperimentResult[];
	/** Samples in the files for this run; only the first 50 fit on one experiment. */
	total: number;
	flipRate: number;
};

/** Split results into one run per attack and ε, the unit an experiment card compares. */
export function groupRuns(results: ExperimentResult[]): ResultRun[] {
	const runs = new Map<string, ResultRun>();
	const seen = new Set<string>();
	for (const result of results) {
		if (seen.has(result.id)) continue;
		seen.add(result.id);
		const key = `${result.attack.trim().toUpperCase()}|${formatEpsilon(result.epsilon)}`;
		const run = runs.get(key) ?? {
			key,
			attack: result.attack.trim(),
			epsilon: result.epsilon,
			results: [],
			total: 0,
			flipRate: 0,
		};
		run.results.push(result);
		runs.set(key, run);
	}
	return [...runs.values()]
		.map((run) => ({
			...run,
			total: run.results.length,
			results: run.results.slice(0, MAX_RESULTS_PER_EXPERIMENT),
			flipRate:
				run.results.filter(predictionFlipped).length / run.results.length,
		}))
		.sort((a, b) => a.attack.localeCompare(b.attack) || a.epsilon - b.epsilon);
}

export function runTitle(run: Pick<ResultRun, "attack" | "epsilon">) {
	return `${run.attack} at ε = ${formatEpsilon(run.epsilon)}`;
}
