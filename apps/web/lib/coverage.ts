import type { Experiment } from "./research-data";
import type { Evidence, Paper } from "./research-models";
import { citationAuthor } from "./traceability.ts";

/**
 * Coverage matrix: which combinations of methods (attack × explainer, model ×
 * dataset, …) the papers in a library have already tested, built only from
 * passages the researcher saved. A paper covers a value when one of its
 * saved Method or Result passages names it; claims and limitations are left
 * out because they often name what a paper did *not* do.
 */

export const FACET_IDS = [
	"attack",
	"explainer",
	"model",
	"dataset",
	"threat",
	"modality",
	"metric",
] as const;

export type FacetId = (typeof FACET_IDS)[number];

export type Facet = {
	id: FacetId;
	label: string;
	plural: string;
};

export const FACETS: Record<FacetId, Facet> = {
	attack: { id: "attack", label: "Attack", plural: "Attacks" },
	explainer: { id: "explainer", label: "Explainer", plural: "Explainers" },
	model: { id: "model", label: "Model", plural: "Models" },
	dataset: { id: "dataset", label: "Dataset", plural: "Datasets" },
	threat: { id: "threat", label: "Threat model", plural: "Threat models" },
	modality: { id: "modality", label: "Modality", plural: "Modalities" },
	metric: { id: "metric", label: "Metric", plural: "Metrics" },
};

/** Passage kinds that count as evidence that a paper tested something. */
export const COVERAGE_KINDS: ReadonlyArray<Evidence["kind"]> = [
	"method",
	"result",
];

type Term = {
	/** Canonical label. `$1` is replaced by the first capture group. */
	label: string;
	/** Label used when the pattern matched without its optional group. */
	bareLabel?: string;
	patterns: RegExp[];
};

const term = (label: string, patterns: RegExp[], bareLabel?: string): Term => ({
	label,
	bareLabel,
	// Compiled once with the global flag so matchAll can walk every mention.
	patterns: patterns.map((pattern) =>
		pattern.global ? pattern : new RegExp(pattern.source, `${pattern.flags}g`),
	),
});

// Order matters: rows and columns follow it. Patterns avoid common words
// (mask, lime, cam) by matching the method names' usual capitalisation.
const VOCABULARY: Record<FacetId, Term[]> = {
	attack: [
		term("FGSM", [/(?<![\w-])FGSM\b/i, /\bfast gradient sign\b/i]),
		term("BIM", [
			/(?<![\w-])BIM\b/,
			/\bbasic iterative method\b/i,
			/(?<![\w-])I-FGSM\b/i,
		]),
		term("PGD", [/(?<![\w-])PGD\b/, /\bprojected gradient descent\b/i]),
		term("MIM", [
			/(?<![\w-])MIM\b/,
			/\bmomentum iterative\b/i,
			/(?<![\w-])MI-FGSM\b/i,
		]),
		term("C&W", [
			/(?<![\w&])C\s?&\s?W(?![\w&])/,
			/\bCarlini\s?(?:&|and|-)?\s?Wagner\b/i,
			/\bCW attacks?\b/i,
		]),
		term("DeepFool", [/\bDeepFool\b/i]),
		term("JSMA", [
			/(?<![\w-])JSMA\b/,
			/\bJacobian-based saliency map attack\b/i,
		]),
		term("StAdv", [/\bstAdv\b/i, /\bspatially transformed adversarial\b/i]),
		term("AutoAttack", [/\bAuto-?Attack\b/i]),
		term("Square Attack", [/\bSquare Attack\b/i]),
		term("SimBA", [/\bSimBA\b/]),
		term("HopSkipJump", [/\bHopSkipJump(?:Attack)?\b/i]),
		term("Boundary Attack", [/\bBoundary Attack\b/i]),
		term("One-pixel", [/\bone[- ]pixel attacks?\b/i]),
		term("UAP", [
			/\buniversal adversarial perturbations?\b/i,
			/(?<![\w-])UAPs?\b/,
		]),
		term("Adversarial patch", [/\badversarial patch(?:es)?\b/i]),
		term("ADV²", [/(?<![\w-])ADV\s?(?:\^?2|²)(?!\w)/]),
		term("AdvEdge", [/\bAdvEdge(?![\w+])/]),
		term("AdvEdge+", [/\bAdvEdge\s?\+/]),
		term("SingleADV", [/\bSingle-?ADV\b/i]),
		term("AdViT", [/\bAdViT\b/]),
		term("QuScore", [/\bQuScore\b/i]),
		term("OpaqueAttack", [/\bOpaqueAttack\b/i]),
		term("AdvChar", [/\bAdvChar\b/i]),
		term("TextFooler", [/\bTextFooler\b/i]),
		term("TextBugger", [/\bTextBugger\b/i]),
		term("DeepWordBug", [/\bDeepWordBug\b/i]),
		term("HotFlip", [/\bHotFlip\b/i]),
		term("BERT-Attack", [/\bBERT-?Attack\b/i]),
		term("Backdoor", [
			/\bbackdoor(?:ed|s)?\b/i,
			/\btrojan(?:ed)? (?:attacks?|models?)\b/i,
		]),
		term("Membership inference", [/\bmembership inference\b/i]),
	],
	explainer: [
		term("CAM", [
			/(?<![\w-])CAM(?![\w+])/,
			/(?<!gradient-weighted )\bclass activation map(?:s|ping)?\b/i,
		]),
		term("Grad-CAM", [
			/\bGrad[- ]?CAM(?![\w+])/i,
			/\bgradient-weighted class activation map(?:s|ping)?\b/i,
		]),
		term("Grad-CAM++", [/\bGrad[- ]?CAM\s?\+\+/i]),
		term("Score-CAM", [/\bScore[- ]?CAM\b/i]),
		term("XGrad-CAM", [/\bXGrad[- ]?CAM\b/i]),
		term("Layer-CAM", [/\bLayer[- ]?CAM\b/i]),
		term("Eigen-CAM", [/\bEigen[- ]?CAM\b/i]),
		term("Ablation-CAM", [/\bAblation[- ]?CAM\b/i]),
		term("HiResCAM", [/\bHiRes[- ]?CAM\b/i]),
		term("Grad", [
			/(?<![\w-])Grad(?![\w-])/,
			/\bvanilla gradients?\b/i,
			/\bgradient saliency\b/i,
		]),
		term("Integrated Gradients", [/\bintegrated gradients?\b/i]),
		term("SmoothGrad", [/\bSmooth[- ]?Grad\b/i]),
		term("Guided Backprop", [/\bguided back-?prop(?:agation)?\b/i]),
		term("LRP", [/(?<![\w-])LRP\b/, /\blayer-wise relevance propagation\b/i]),
		term("DeepLIFT", [/\bDeepLIFT\b/i]),
		term("LIME", [/(?<![\w-])LIME(?!\w)/]),
		term("SHAP", [
			/(?<![\w-])(?:Kernel|Deep|Tree|Gradient)?SHAP(?!\w)/,
			/\bShapley additive explanations?\b/i,
		]),
		term("RTS", [/(?<![\w-])RTS(?![\w-])/, /\breal-time saliency\b/i]),
		term("MASK", [/(?<![\w-])MASK(?![\w-])/, /\bmeaningful perturbations?\b/i]),
		term("Attention rollout", [/\battention rollout\b/i]),
	],
	model: [
		term("ResNet-$1", [/\bResNet[- ]?(18|34|50|101|152)\b/i]),
		term("Wide-ResNet", [/\bWide[- ]?ResNets?\b/i, /\bWRN-\d+-\d+\b/]),
		term("VGG-$1", [/\bVGG[- ]?(11|13|16|19)\b/i]),
		term("DenseNet-$1", [/\bDenseNet[- ]?(121|161|169|201)\b/i]),
		term("Inception-v$1", [/\bInception(?:Net)?[- ]?v?([34])\b/i]),
		term("Xception", [/\bXception(?:Net)?\b/i]),
		term(
			"MobileNetV$1",
			[/\bMobileNet[- ]?(?:V([123]))?(?![\w-])/i],
			"MobileNet",
		),
		term(
			"EfficientNet-$1",
			[/\bEfficientNet(?:[- ]?(B[0-7]))?(?![\w-])/i],
			"EfficientNet",
		),
		term("ViT", [/(?<![\w-])ViTs?(?!\w)/, /\bvision transformers?\b/i]),
		term("DeiT", [/\bDeiT\b/]),
		term("Swin", [/\bSwin(?:[- ]Transformer)?\b/]),
		term("MaxViT", [/\bMaxViT\b/]),
		term("ConvNeXt", [/\bConvNeXt\b/i]),
		term("U-Net", [/\bU-?Net\b/]),
		term("BERT", [/(?<![\w-])BERT(?!\w|-?Attack)/]),
		term("RoBERTa", [/\bRoBERTa\b/]),
		term("DistilBERT", [/\bDistilBERT\b/i]),
		term("ALBERT", [/(?<![\w-])ALBERT(?![\w-])/]),
		term("ClinicalBERT", [/\bClinical-?BERT\b/i]),
		term("XLNet", [/\bXLNet\b/i]),
		term("LSTM", [/(?<![\w-])LSTMs?\b/]),
		term("BiLSTM", [/\bBi-?LSTMs?\b/i]),
		term("XGBoost", [/\bXGBoost\b/i]),
		term("Random forest", [/\brandom forests?\b/i]),
		term("SVM", [/(?<![\w-])SVMs?\b/, /\bsupport vector machines?\b/i]),
		term("Logistic regression", [/\blogistic regression\b/i]),
	],
	dataset: [
		term("CIFAR-10", [/\bCIFAR-?10(?!\d|\.\d)/i]),
		term("CIFAR-10.1", [/\bCIFAR-?10\.1\b/i]),
		term("CIFAR-100", [/\bCIFAR-?100\b/i]),
		term("ImageNet", [/(?<!Tiny[- ])(?<![\w-])ImageNet(?:-1k)?\b/i]),
		term("Tiny ImageNet", [/\bTiny[- ]?ImageNet\b/i]),
		term("MNIST", [/(?<![\w-])MNIST\b/]),
		term("Fashion-MNIST", [/\bFashion-?MNIST\b/i]),
		term("$1MNIST", [
			/\b(Retina|Blood|Derma|Path|Chest|OCT|Pneumonia|Breast|Tissue|OrganA|OrganC|OrganS)MNIST\b/,
		]),
		term("SVHN", [/\bSVHN\b/]),
		term("GTSRB", [/\bGTSRB\b/]),
		term("CelebA", [/\bCelebA\b/]),
		term("VGGFace2", [/\bVGG-?Face-?2\b/i]),
		term("ADNI", [/\bADNI\b/]),
		term("OASIS", [/\bOASIS(?:-\d)?\b/]),
		term("BraTS", [/\bBraTS\b/]),
		term("UK Biobank", [/\bUK Biobank\b/i]),
		term("MIMIC-$1", [/\bMIMIC-?(III|IV)\b/i]),
		term("eICU", [/\beICU\b/]),
		term("PhysioNet", [/\bPhysioNet\b/i]),
		term("PAD-UFES-20", [/\bPAD-UFES(?:-20)?\b/i]),
		term("ISIC", [/\bISIC\b/]),
		term("HAM10000", [/\bHAM-?10000\b/i]),
		term("CheXpert", [/\bCheXpert\b/i]),
		term("ChestX-ray14", [/\bChestX-?ray-?14\b/i]),
		term("IMDB", [/\bIMDB\b/i]),
		term("SST-2", [/\bSST-?2\b/i]),
		term("AG News", [/\bAG[ '’]?s? News\b/i]),
		term("Yelp", [/\bYelp\b/]),
		term("KazSAnDRA", [/\bKazSAnDRA\b/i]),
		term("RuSentiment", [/\bRuSentiment\b/i]),
	],
	threat: [
		term("White-box", [/\bwhite[- ]box\b/i]),
		term("Black-box", [
			/\bblack[- ]box (?:attacks?|settings?|scenarios?|threat models?|adversar\w*|access)\b/i,
		]),
		term("Gray-box", [/\bgr[ae]y[- ]box\b/i]),
		term("Score-based", [/\bscore-based\b/i]),
		term("Decision-based", [/\bdecision-based\b/i]),
		term("Transfer-based", [/\btransfer-based\b/i]),
		term("Targeted", [/\btargeted (?:attacks?|settings?|scenarios?)\b/i]),
		term("Untargeted", [/\buntargeted\b/i]),
	],
	modality: [
		term("MRI", [/(?<![\w-])s?MRI\b/, /\bmagnetic resonance imaging\b/i]),
		term("fMRI", [/\bfMRI\b/i]),
		term("PET", [/(?<![\w-])PET\b/]),
		term("CT", [/(?<![\w-])CT(?![\w-])/, /\bcomputed tomography\b/i]),
		term("X-ray", [/\bX-?rays?\b/i, /\bradiographs?\b/i]),
		term("EEG", [/\bEEG\b/]),
		term("ECG", [/\bE[CK]G\b/]),
		term("EHR", [/\bEHRs?\b/, /\belectronic health records?\b/i]),
		term("Clinical text", [
			/\bclinical (?:notes?|text|reports?)\b/i,
			/\bradiology reports?\b/i,
		]),
		term("Tabular", [/\btabular\b/i]),
		term("Time series", [/\btime[- ]series\b/i]),
		term("Histopathology", [
			/\bhistopatholog\w*/i,
			/\bwhole[- ]slide images?\b/i,
		]),
		term("Dermoscopy", [/\bdermoscop\w*/i, /\bskin lesions?\b/i]),
	],
	metric: [
		term("Attack success rate", [/\battack success rates?\b/i]),
		term("IoU", [/(?<![\w-])IoU\b/, /\bintersection[- ]over[- ]union\b/i]),
		term("SSIM", [/\bSSIM\b/, /\bstructural similarity\b/i]),
		term("Pearson r", [/\bPearson\b/]),
		term("Spearman", [/\bSpearman\b/]),
		term("Top-k intersection", [/\btop-?k intersection\b/i]),
		term("L1 distance", [/\bL1 (?:distance|norm)\b/i]),
		term("PSNR", [/\bPSNR\b/]),
		term("Robust accuracy", [/\brobust accuracy\b/i]),
		term("AUROC", [
			/\bAUROC\b/,
			/(?<![\w-])AUC\b/,
			/\barea under the (?:ROC|receiver operating)/i,
		]),
		term("F1", [/(?<![\w-])F1(?:[- ]score)?\b/]),
		term("Transferability", [/\btransferability\b/i]),
		term("Query efficiency", [
			/\bquery[- ]efficien\w*/i,
			/\bnumber of queries\b/i,
		]),
	],
};

/** A term a researcher added for their own topic, e.g. a new attack. */
export type CustomTerm = { facet: FacetId; label: string };

/** Browser storage key for the researcher's own coverage terms. */
export const CUSTOM_TERMS_STORAGE_KEY = "regap:coverage-terms:v1";

export const MAX_CUSTOM_TERMS = 100;

export function isCustomTermList(value: unknown): value is CustomTerm[] {
	return (
		Array.isArray(value) &&
		value.length <= MAX_CUSTOM_TERMS &&
		value.every(
			(item) =>
				item !== null &&
				typeof item === "object" &&
				FACET_IDS.includes((item as CustomTerm).facet) &&
				typeof (item as CustomTerm).label === "string" &&
				cleanTermLabel((item as CustomTerm).label) ===
					(item as CustomTerm).label,
		)
	);
}

/** Trim and bound a custom term label; empty when unusable. */
export function cleanTermLabel(label: string): string {
	const clean = label.replace(/\s+/g, " ").trim();
	return clean.length >= 2 && clean.length <= 40 ? clean : "";
}

function escapeRegExp(value: string) {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function customPattern(label: string): RegExp {
	return new RegExp(`(?<![\\w-])${escapeRegExp(label)}(?![\\w-])`, "i");
}

export type Detection = { facet: FacetId; value: string };

/** Where a term was found in a passage, for highlighting. */
export type TermSpan = Detection & { start: number; end: number };

type Candidate = { start: number; end: number; value: string };

function termLabel(definition: Term, match: RegExpMatchArray): string {
	if (!definition.label.includes("$1")) return definition.label;
	const group = match[1];
	if (group === undefined) return definition.bareLabel ?? definition.label;
	// A leading group is a name ("DermaMNIST") and keeps its spelling; a
	// trailing one is a version ("v3", "B0", "IV") and is upper-cased.
	return definition.label.replace(
		"$1",
		definition.label.startsWith("$1") ? group : group.toUpperCase(),
	);
}

function facetCandidates(
	text: string,
	facet: FacetId,
	custom: CustomTerm[],
): Candidate[] {
	const candidates: Candidate[] = [];
	const definitions: Term[] = [
		...VOCABULARY[facet],
		...custom
			.filter((item) => item.facet === facet)
			.map((item) => term(item.label, [customPattern(item.label)])),
	];
	for (const definition of definitions)
		for (const pattern of definition.patterns)
			for (const match of text.matchAll(pattern)) {
				if (match.index === undefined || match[0].length === 0) continue;
				candidates.push({
					start: match.index,
					end: match.index + match[0].length,
					value: termLabel(definition, match),
				});
			}
	return candidates;
}

/**
 * Every method name a passage mentions, in reading order. Within a facet,
 * overlapping matches keep the longest one, so "Grad-CAM++" is not also
 * read as "Grad-CAM" or "CAM".
 */
export function findTermSpans(
	text: string,
	facets: readonly FacetId[] = FACET_IDS,
	custom: CustomTerm[] = [],
): TermSpan[] {
	const spans: TermSpan[] = [];
	for (const facet of facets) {
		const accepted: Candidate[] = [];
		const candidates = facetCandidates(text, facet, custom).sort(
			(a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start,
		);
		for (const candidate of candidates)
			if (
				!accepted.some(
					(item) => candidate.start < item.end && item.start < candidate.end,
				)
			)
				accepted.push(candidate);
		for (const candidate of accepted) spans.push({ ...candidate, facet });
	}
	return spans.sort((a, b) => a.start - b.start || b.end - a.end);
}

/** The distinct values each facet takes in a passage, facet by facet. */
export function detectTerms(
	text: string,
	facets: readonly FacetId[] = FACET_IDS,
	custom: CustomTerm[] = [],
): Detection[] {
	const spans = findTermSpans(text, facets, custom);
	const found: Detection[] = [];
	for (const facet of facets)
		for (const value of new Set(
			spans.filter((span) => span.facet === facet).map((span) => span.value),
		))
			found.push({ facet, value });
	return found;
}

function emptyFacetRecord<T>(make: () => T): Record<FacetId, T> {
	return Object.fromEntries(FACET_IDS.map((id) => [id, make()])) as Record<
		FacetId,
		T
	>;
}

export type PaperCoverage = {
	paper: Paper;
	/** facet → value → the saved Method/Result passages that name it. */
	mentions: Record<FacetId, Record<string, Evidence[]>>;
};

export function paperCoverage(
	paper: Paper,
	custom: CustomTerm[] = [],
): PaperCoverage {
	const mentions = emptyFacetRecord<Record<string, Evidence[]>>(() => ({}));
	for (const evidence of paper.evidence ?? []) {
		if (!COVERAGE_KINDS.includes(evidence.kind)) continue;
		for (const { facet, value } of detectTerms(
			evidence.quote,
			FACET_IDS,
			custom,
		)) {
			const list = mentions[facet][value] ?? [];
			list.push(evidence);
			mentions[facet][value] = list;
		}
	}
	return { paper, mentions };
}

export type ExperimentCoverage = {
	experiment: Experiment;
	values: Record<FacetId, string[]>;
};

/**
 * What one of your own experiments covers, read from its title and
 * hypothesis plus the attack named on its logged results. Baseline and
 * metric text are skipped: they describe controls and scores ("mean CAM
 * SSIM"), not the method under test.
 */
export function experimentCoverage(
	experiment: Experiment,
	custom: CustomTerm[] = [],
): ExperimentCoverage {
	const values = emptyFacetRecord<string[]>(() => []);
	const add = (facet: FacetId, value: string) => {
		if (!values[facet].includes(value)) values[facet].push(value);
	};
	for (const { facet, value } of detectTerms(
		`${experiment.title}\n${experiment.hypothesis}`,
		FACET_IDS,
		custom,
	))
		add(facet, value);
	for (const attack of new Set(
		(experiment.results ?? []).map((result) => result.attack.trim()),
	)) {
		if (!attack) continue;
		const named = detectTerms(attack, ["attack"], custom);
		if (named.length) for (const { value } of named) add("attack", value);
		else add("attack", attack.slice(0, 40));
	}
	return { experiment, values };
}

export function hasCoverage(
	source: PaperCoverage | ExperimentCoverage,
): boolean {
	return "mentions" in source
		? FACET_IDS.some((facet) => Object.keys(source.mentions[facet]).length > 0)
		: FACET_IDS.some((facet) => source.values[facet].length > 0);
}

export function paperValues(source: PaperCoverage, facet: FacetId): string[] {
	return Object.keys(source.mentions[facet]);
}

function sourceValues(
	source: PaperCoverage | ExperimentCoverage,
	facet: FacetId,
): string[] {
	return "mentions" in source
		? paperValues(source, facet)
		: source.values[facet];
}

/** Sort key that keeps the vocabulary's order, then custom, then unknown values. */
function orderIndex(facet: FacetId, value: string, custom: CustomTerm[]) {
	const terms = VOCABULARY[facet];
	for (const [index, definition] of terms.entries()) {
		if (definition.label === value || definition.bareLabel === value)
			return index;
		if (definition.label.includes("$1")) {
			const [before, after] = definition.label.split("$1") as [string, string];
			if (
				value.startsWith(before) &&
				value.endsWith(after) &&
				value.length > before.length + after.length
			)
				return index;
		}
	}
	const customIndex = custom.findIndex(
		(item) => item.facet === facet && item.label === value,
	);
	return customIndex >= 0 ? 1000 + customIndex : 5000;
}

export function sortValues(
	facet: FacetId,
	values: Iterable<string>,
	custom: CustomTerm[] = [],
): string[] {
	return [...new Set(values)].sort(
		(a, b) =>
			orderIndex(facet, a, custom) - orderIndex(facet, b, custom) ||
			a.localeCompare(b, "en", { numeric: true }),
	);
}

export type CellState = "both" | "papers" | "ours" | "empty";

export type CoverageCell = {
	row: string;
	column: string;
	papers: PaperCoverage[];
	experiments: ExperimentCoverage[];
	state: CellState;
};

export type CoverageFilter = { facet: FacetId; value: string } | null;

export type CoverageMatrix = {
	rowFacet: FacetId;
	columnFacet: FacetId;
	rows: string[];
	columns: string[];
	/** cells[rowIndex][columnIndex] */
	cells: CoverageCell[][];
	summary: Record<CellState, number> & { total: number };
	/** Sources that passed the filter and name at least one row or column value. */
	paperCount: number;
	experimentCount: number;
};

function matchesFilter(
	source: PaperCoverage | ExperimentCoverage,
	filter: CoverageFilter,
) {
	return !filter || sourceValues(source, filter.facet).includes(filter.value);
}

export function buildCoverageMatrix(options: {
	papers: PaperCoverage[];
	experiments: ExperimentCoverage[];
	rowFacet: FacetId;
	columnFacet: FacetId;
	filter?: CoverageFilter;
	custom?: CustomTerm[];
}): CoverageMatrix {
	const { rowFacet, columnFacet, custom = [] } = options;
	const filter = options.filter ?? null;
	const papers = options.papers.filter((source) =>
		matchesFilter(source, filter),
	);
	const experiments = options.experiments.filter((source) =>
		matchesFilter(source, filter),
	);
	const all = [...papers, ...experiments];
	const rows = sortValues(
		rowFacet,
		all.flatMap((source) => sourceValues(source, rowFacet)),
		custom,
	);
	const columns = sortValues(
		columnFacet,
		all.flatMap((source) => sourceValues(source, columnFacet)),
		custom,
	);
	const summary = { both: 0, papers: 0, ours: 0, empty: 0, total: 0 };
	const cells = rows.map((row) =>
		columns.map((column) => {
			const covers = (source: PaperCoverage | ExperimentCoverage) =>
				sourceValues(source, rowFacet).includes(row) &&
				sourceValues(source, columnFacet).includes(column);
			const cellPapers = papers.filter(covers);
			const cellExperiments = experiments.filter(covers);
			const state: CellState =
				cellPapers.length && cellExperiments.length
					? "both"
					: cellPapers.length
						? "papers"
						: cellExperiments.length
							? "ours"
							: "empty";
			summary[state] += 1;
			summary.total += 1;
			return {
				row,
				column,
				papers: cellPapers,
				experiments: cellExperiments,
				state,
			};
		}),
	);
	const named = (source: PaperCoverage | ExperimentCoverage) =>
		sourceValues(source, rowFacet).length > 0 ||
		sourceValues(source, columnFacet).length > 0;
	return {
		rowFacet,
		columnFacet,
		rows,
		columns,
		cells,
		summary,
		paperCount: papers.filter(named).length,
		experimentCount: experiments.filter(named).length,
	};
}

/** Every value a facet takes across the sources, in display order. */
export function facetValues(
	facet: FacetId,
	papers: PaperCoverage[],
	experiments: ExperimentCoverage[],
	custom: CustomTerm[] = [],
): string[] {
	return sortValues(
		facet,
		[...papers, ...experiments].flatMap((source) =>
			sourceValues(source, facet),
		),
		custom,
	);
}

const QUESTION_TEMPLATES: Array<{
	facets: [FacetId, FacetId];
	text: (values: Record<string, string>) => string;
}> = [
	{
		facets: ["attack", "explainer"],
		text: ({ attack, explainer }) =>
			`Does ${attack} also fool ${explainer} explanations?`,
	},
	{
		facets: ["attack", "model"],
		text: ({ attack, model }) => `How robust is ${model} to ${attack}?`,
	},
	{
		facets: ["attack", "dataset"],
		text: ({ attack, dataset }) => `How effective is ${attack} on ${dataset}?`,
	},
	{
		facets: ["explainer", "model"],
		text: ({ explainer, model }) =>
			`How reliable are ${explainer} explanations of ${model}?`,
	},
	{
		facets: ["explainer", "dataset"],
		text: ({ explainer, dataset }) =>
			`How reliable are ${explainer} explanations on ${dataset}?`,
	},
	{
		facets: ["model", "dataset"],
		text: ({ model, dataset }) => `How does ${model} perform on ${dataset}?`,
	},
	{
		facets: ["explainer", "modality"],
		text: ({ explainer, modality }) =>
			`Is ${explainer} trustworthy for ${modality} data?`,
	},
	{
		facets: ["model", "modality"],
		text: ({ model, modality }) =>
			`How well does ${model} handle ${modality} data?`,
	},
];

function cellQuestion(
	rowFacet: FacetId,
	row: string,
	columnFacet: FacetId,
	column: string,
) {
	const values: Record<string, string> = {
		[rowFacet]: row,
		[columnFacet]: column,
	};
	const template = QUESTION_TEMPLATES.find(
		({ facets }) =>
			(facets[0] === rowFacet && facets[1] === columnFacet) ||
			(facets[0] === columnFacet && facets[1] === rowFacet),
	);
	return template
		? template.text(values)
		: `What happens when ${row} meets ${column}?`;
}

function listLabels(sources: PaperCoverage[]) {
	const labels = sources.map(
		({ paper }) => `${citationAuthor(paper.authors)} (${paper.year})`,
	);
	if (labels.length <= 2) return labels.join(" and ");
	return `${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}`;
}

function clip(text: string, max: number) {
	return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

export type GapDraft = {
	title: string;
	description: string;
	nextStep: string;
	sourceIds: string[];
	evidenceIds: string[];
};

/**
 * Prefill a candidate gap for a combination no paper in the library covers
 * (an empty cell, or one only your own experiments cover). It cites the
 * papers that cover each half, with the passages that say so; the
 * researcher still edits and confirms it in the normal gap form.
 */
export function draftGapFromCell(
	matrix: Pick<CoverageMatrix, "rowFacet" | "columnFacet">,
	cell: Pick<CoverageCell, "row" | "column">,
	allPapers: PaperCoverage[],
	options: {
		maxPapers?: number;
		maxPassages?: number;
		/** The matrix's filter: the claim then covers only those papers. */
		filter?: CoverageFilter;
	} = {},
): GapDraft {
	const { rowFacet, columnFacet } = matrix;
	const { row, column } = cell;
	const filter = options.filter ?? null;
	const papers = allPapers.filter((source) => matchesFilter(source, filter));
	const withRow = papers.filter(
		(source) => source.mentions[rowFacet][row]?.length,
	);
	const withColumn = papers.filter(
		(source) => source.mentions[columnFacet][column]?.length,
	);
	// Alternate between the two halves so both are cited when space is short.
	const maxPapers = options.maxPapers ?? 6;
	const rowOnly = withRow.filter((source) => !withColumn.includes(source));
	const columnOnly = withColumn.filter((source) => !withRow.includes(source));
	const related = withRow.filter((source) => withColumn.includes(source));
	for (
		let index = 0;
		index < Math.max(rowOnly.length, columnOnly.length);
		index += 1
	)
		for (const source of [rowOnly[index], columnOnly[index]])
			if (source && related.length < maxPapers) related.push(source);
	const evidenceIds: string[] = [];
	for (const source of related)
		for (const evidence of [
			...(source.mentions[rowFacet][row] ?? []),
			...(source.mentions[columnFacet][column] ?? []),
		])
			if (!evidenceIds.includes(evidence.id)) evidenceIds.push(evidence.id);

	const rowLabel = FACETS[rowFacet].label.toLowerCase();
	const columnLabel = FACETS[columnFacet].label.toLowerCase();
	const scope = filter
		? `No paper in this library that names the ${FACETS[filter.facet].label.toLowerCase()} ${filter.value}`
		: "No paper in this library";
	const parts = [
		`${scope} has a saved method or result passage that covers the ${rowLabel} ${row} together with the ${columnLabel} ${column}.`,
	];
	for (const [value, sources] of [
		[row, withRow],
		[column, withColumn],
	] as const) {
		const shown = sources.filter((source) => related.includes(source));
		if (shown.length === 0) continue;
		const more = sources.length - shown.length;
		parts.push(
			`${value} is covered by ${listLabels(shown)}${more > 0 ? ` and ${more} more ${more === 1 ? "paper" : "papers"}` : ""}.`,
		);
	}
	parts.push(
		"This is a candidate until a wider search confirms that no published work tests the combination.",
	);
	const setup = related[0];
	return {
		title: clip(cellQuestion(rowFacet, row, columnFacet, column), 200),
		description: clip(parts.join(" "), 1500),
		nextStep: clip(
			`Search for published work that tests ${row} with ${column} and record the query under Challenge and review. If none turns up, plan an experiment that applies ${row} with ${column}${setup ? `, reusing the setup of ${citationAuthor(setup.paper.authors)} (${setup.paper.year})` : ""}.`,
			1000,
		),
		sourceIds: related.map((source) => source.paper.id),
		evidenceIds: evidenceIds.slice(0, options.maxPassages ?? 12),
	};
}
