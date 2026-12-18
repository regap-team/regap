import assert from "node:assert/strict";
import test from "node:test";

import { papersToBibtex } from "./citations.ts";
import {
	buildCoverageMatrix,
	cleanTermLabel,
	detectTerms,
	draftGapFromCell,
	experimentCoverage,
	facetValues,
	findTermSpans,
	isCustomTermList,
	MAX_CUSTOM_TERMS,
	paperCoverage,
	sortValues,
} from "./coverage.ts";
import {
	bibtexKeys,
	comparisonRows,
	comparisonTableLatex,
	csvField,
	matrixCsv,
	matrixLatex,
} from "./coverage-export.ts";
import { isGap } from "./research-data.ts";

const values = (text, facet, custom) =>
	detectTerms(text, facet ? [facet] : undefined, custom).map(
		(item) => item.value,
	);

const passage = (id, kind, quote, location = "p. 3964") => ({
	id,
	kind,
	quote,
	location,
	note: "",
	verified: true,
	createdAt: "2026-12-04T00:00:00.000Z",
});

// Verbatim passages from Abdukhamidov et al., IEEE TDSC 21(4), 2024.
const frameworks =
	"We implement our attacks on three frameworks (i.e., PGD, C&W, and StAdv) and evaluate the performance using ImageNet, CIFAR-100, and CIFAR-10 datasets.";
const interpreters =
	"We evaluate attacks against various DNNs and interpreters (e.g., Grad, CAM, RTS, and MASK).";
const models =
	"The study employs four state-of-the-art pre-trained DNN models, ResNet-50 [2], DenseNet-169 [36], VGG-16 [37], and Inception-V3 [38] which demonstrate 22.85%, 22.08%, 24.40%, and 21.20% top-1 error rates on the ImageNet dataset, respectively.";

const hardening = {
	id: "manual-hardening-idls-tdsc-2024",
	title:
		"Hardening Interpretable Deep Learning Systems: Investigating Adversarial Threats and Defenses",
	authors:
		"Eldor Abdukhamidov, Mohammed Abuhamad, Simon S. Woo, Eric Chan-Tin, Tamer Abuhmed",
	year: 2024,
	venue:
		"IEEE Transactions on Dependable and Secure Computing, 21(4), 3963–3976",
	summary: "Attacks on interpretable deep learning systems.",
	limitation: "",
	evidence: [
		passage(
			"evidence-claim",
			"claim",
			"Interpretation models built on Grad-CAM are also susceptible to FGSM.",
			"p. 3963",
		),
		passage("evidence-frameworks", "method", frameworks),
		passage("evidence-interpreters", "method", interpreters),
		passage("evidence-models", "method", models, "p. 3968"),
	],
};

const experiment = (epsilon, overrides = {}) => ({
	id: `experiment-fgsm-gradcam-eps-${epsilon}-255`,
	gapId: "gap-custom-fgsm-gradcam-stability",
	title: `FGSM ε = ${epsilon}/255 vs. Grad-CAM on CIFAR-10 ResNet-18`,
	hypothesis:
		"FGSM flips most predictions while the Grad-CAM heatmap of the predicted class stays similar.",
	baseline: "Random ±ε sign noise on the same images.",
	metric: "Mean CAM SSIM on flipped predictions",
	status: "complete",
	createdAt: "2026-12-04T00:00:00.000Z",
	...overrides,
});

const experiments = [1, 2, 4, 8].map((epsilon) => experiment(epsilon));

test("tags the attacks, explainers, models and datasets the Hardening passages name", () => {
	assert.deepEqual(values(frameworks, "attack"), ["PGD", "C&W", "StAdv"]);
	assert.deepEqual(values(frameworks, "dataset"), [
		"ImageNet",
		"CIFAR-100",
		"CIFAR-10",
	]);
	assert.deepEqual(values(interpreters, "explainer"), [
		"Grad",
		"CAM",
		"RTS",
		"MASK",
	]);
	assert.deepEqual(values(models, "model"), [
		"ResNet-50",
		"DenseNet-169",
		"VGG-16",
		"Inception-v3",
	]);
	assert.deepEqual(values(models, "dataset"), ["ImageNet"]);
});

test("does not read common words as method names", () => {
	assert.deepEqual(
		detectTerms(
			"A binary mask, lime juice, a cam shaft and a grad student; the black-box nature of DNNs.",
		),
		[],
	);
	assert.deepEqual(values("We test in a black-box setting.", "threat"), [
		"Black-box",
	]);
	assert.deepEqual(values("untargeted attacks", "threat"), ["Untargeted"]);
});

test("keeps the longest overlapping name", () => {
	assert.deepEqual(values("Grad-CAM++ and Grad-CAM and CAM", "explainer"), [
		"Grad-CAM++",
		"Grad-CAM",
		"CAM",
	]);
	assert.deepEqual(values("Grad CAM and XGrad-CAM", "explainer"), [
		"Grad-CAM",
		"XGrad-CAM",
	]);
	assert.deepEqual(values("CIFAR-100, CIFAR-10.1 and CIFAR10", "dataset"), [
		"CIFAR-100",
		"CIFAR-10.1",
		"CIFAR-10",
	]);
	assert.deepEqual(values("AdViT fools ViT and DeiT", "attack"), ["AdViT"]);
	assert.deepEqual(values("AdViT fools ViT and DeiT", "model"), [
		"ViT",
		"DeiT",
	]);
	assert.deepEqual(values("BERT-Attack on RoBERTa and BERT", "model"), [
		"RoBERTa",
		"BERT",
	]);
	assert.deepEqual(values("Wide ResNet-50 and ResNet50", "model"), [
		"Wide-ResNet",
		"ResNet-50",
	]);
});

test("normalises model and dataset versions", () => {
	assert.deepEqual(
		values(
			"resnet18, Inception v3, efficientnet-b0, EfficientNet, MobileNetV2, mobilenet",
			"model",
		),
		[
			"ResNet-18",
			"Inception-v3",
			"EfficientNet-B0",
			"EfficientNet",
			"MobileNetV2",
			"MobileNet",
		],
	);
	assert.deepEqual(values("MIMIC-iv, DermaMNIST and MNIST", "dataset"), [
		"MIMIC-IV",
		"DermaMNIST",
		"MNIST",
	]);
	assert.deepEqual(values("C&W, Carlini and Wagner, ADV^2, ADV²", "attack"), [
		"C&W",
		"ADV²",
	]);
});

// Verbatim passages from Chakraborty et al., CVPR Workshops 2022, pp. 187–189.
test("tags the prior-work passages the demo review found", () => {
	assert.deepEqual(
		values(
			"For our experiment, we study adversarial attacks on deep models such as VGG16, ResNet50, and ResNet101, and wide models such as InceptionNetv3 and XceptionNet using Fast Gradient Sign Method (FGSM).",
			"model",
		),
		["VGG-16", "ResNet-50", "ResNet-101", "Inception-v3", "Xception"],
	);
	const nissim =
		"These metrics are computed by comparing a Normalized Inverted Structural Similarity Index (NISSIM) metric of the Grad-CAM generated heatmap for samples from the original test set and samples from the adversarial test set.";
	assert.deepEqual(values(nissim, "explainer"), ["Grad-CAM"]);
	assert.deepEqual(values(nissim, "metric"), ["SSIM"]);
	assert.deepEqual(
		values(
			"We generate results for both black-box attacks (attacks generated using ResNet50 and applied to all models) and a white-box attack (attacks generated for each model).",
			"threat",
		),
		["Black-box", "White-box"],
	);
	assert.deepEqual(
		values(
			"For our case study, we will use a subset of 50 randomly chosen classes from VGGFace2 dataset.",
			"dataset",
		),
		["VGGFace2"],
	);
	assert.deepEqual(
		values("With one exception, InceptionNet v3 and VGG-Face2 agree.", "model"),
		["Inception-v3"],
	);
});

test("reports where each name appears, for highlighting", () => {
	const text = "PGD on CIFAR-10 with CAM";
	assert.deepEqual(
		findTermSpans(text).map(({ start, end, facet, value }) => [
			text.slice(start, end),
			facet,
			value,
		]),
		[
			["PGD", "attack", "PGD"],
			["CIFAR-10", "dataset", "CIFAR-10"],
			["CAM", "explainer", "CAM"],
		],
	);
});

test("custom terms are detected and validated", () => {
	const custom = [{ facet: "model", label: "VisionDES" }];
	assert.deepEqual(
		values("VisionDES and visiondes-like ensembles", "model", custom),
		["VisionDES"],
	);
	assert.equal(cleanTermLabel("  Vision   DES "), "Vision DES");
	assert.equal(cleanTermLabel("x"), "");
	assert.equal(cleanTermLabel("a".repeat(41)), "");
	assert.equal(isCustomTermList(custom), true);
	assert.equal(isCustomTermList([{ facet: "colour", label: "Red" }]), false);
	assert.equal(isCustomTermList([{ facet: "model", label: " Padded" }]), false);
	assert.equal(
		isCustomTermList(
			Array.from({ length: MAX_CUSTOM_TERMS + 1 }, (_, index) => ({
				facet: "model",
				label: `Model ${index}`,
			})),
		),
		false,
	);
});

test("papers count only method and result passages", () => {
	const coverage = paperCoverage(hardening);
	assert.deepEqual(Object.keys(coverage.mentions.attack), [
		"PGD",
		"C&W",
		"StAdv",
	]);
	// The claim names Grad-CAM and FGSM, but claims do not show what was tested.
	assert.equal(coverage.mentions.explainer["Grad-CAM"], undefined);
	assert.equal(coverage.mentions.attack.FGSM, undefined);
	assert.deepEqual(
		coverage.mentions.dataset.ImageNet.map((item) => item.id),
		["evidence-frameworks", "evidence-models"],
	);
});

test("experiments are read from title, hypothesis and logged attacks", () => {
	const coverage = experimentCoverage(
		experiment(8, {
			results: [{ attack: "FGSM" }, { attack: "Gaussian noise" }],
		}),
	);
	assert.deepEqual(coverage.values.attack, ["FGSM", "Gaussian noise"]);
	assert.deepEqual(coverage.values.explainer, ["Grad-CAM"]);
	assert.deepEqual(coverage.values.model, ["ResNet-18"]);
	assert.deepEqual(coverage.values.dataset, ["CIFAR-10"]);
	// "Mean CAM SSIM" in the metric field must not tag CAM.
	assert.equal(coverage.values.explainer.includes("CAM"), false);
});

const paperSources = [paperCoverage(hardening)];
const experimentSources = experiments.map((item) => experimentCoverage(item));

test("builds the attack × explainer matrix for the demo workspace", () => {
	const matrix = buildCoverageMatrix({
		papers: paperSources,
		experiments: experimentSources,
		rowFacet: "attack",
		columnFacet: "explainer",
	});
	assert.deepEqual(matrix.rows, ["FGSM", "PGD", "C&W", "StAdv"]);
	assert.deepEqual(matrix.columns, ["CAM", "Grad-CAM", "Grad", "RTS", "MASK"]);
	const state = (row, column) =>
		matrix.cells[matrix.rows.indexOf(row)][matrix.columns.indexOf(column)]
			.state;
	assert.equal(state("FGSM", "Grad-CAM"), "ours");
	assert.equal(state("PGD", "CAM"), "papers");
	assert.equal(state("FGSM", "CAM"), "empty");
	assert.equal(state("StAdv", "Grad-CAM"), "empty");
	assert.deepEqual(matrix.summary, {
		both: 0,
		papers: 12,
		ours: 1,
		empty: 7,
		total: 20,
	});
	assert.equal(matrix.paperCount, 1);
	assert.equal(matrix.experimentCount, 4);
});

test("a filter keeps only sources that name the value", () => {
	const imagenet = buildCoverageMatrix({
		papers: paperSources,
		experiments: experimentSources,
		rowFacet: "attack",
		columnFacet: "model",
		filter: { facet: "dataset", value: "ImageNet" },
	});
	assert.deepEqual(imagenet.rows, ["PGD", "C&W", "StAdv"]);
	assert.equal(imagenet.experimentCount, 0);
	assert.deepEqual(facetValues("dataset", paperSources, experimentSources), [
		"CIFAR-10",
		"CIFAR-100",
		"ImageNet",
	]);
});

test("sorts values in vocabulary order, then custom, then unknown", () => {
	assert.deepEqual(
		sortValues(
			"model",
			["Zeta", "VisionDES", "VGG-16", "ResNet-50", "ResNet-18"],
			[{ facet: "model", label: "VisionDES" }],
		),
		["ResNet-18", "ResNet-50", "VGG-16", "VisionDES", "Zeta"],
	);
});

test("drafts a cited candidate gap for an empty cell", () => {
	const matrix = { rowFacet: "attack", columnFacet: "explainer" };
	const draft = draftGapFromCell(
		matrix,
		{ row: "FGSM", column: "CAM" },
		paperSources,
	);
	assert.equal(draft.title, "Does FGSM also fool CAM explanations?");
	assert.match(draft.description, /CAM is covered by Abdukhamidov et al\./);
	assert.match(draft.nextStep, /Abdukhamidov et al\. \(2024\)/);
	assert.deepEqual(draft.sourceIds, [hardening.id]);
	assert.deepEqual(draft.evidenceIds, ["evidence-interpreters"]);
	assert.equal(
		isGap({
			...draft,
			id: "gap-custom-draft",
			confidence: "Needs validation",
		}),
		true,
	);
});

test("a drafted gap under a filter only claims what the filter covers", () => {
	const draft = draftGapFromCell(
		{ rowFacet: "attack", columnFacet: "explainer" },
		{ row: "FGSM", column: "CAM" },
		paperSources,
		{ filter: { facet: "dataset", value: "SVHN" } },
	);
	assert.match(
		draft.description,
		/^No paper in this library that names the dataset SVHN has a saved/,
	);
	assert.deepEqual(draft.sourceIds, []);
});

test("a drafted gap cites both halves when there are many papers", () => {
	const columnPapers = Array.from({ length: 8 }, (_, index) =>
		paperCoverage({
			...hardening,
			id: `manual-cam-${index}`,
			evidence: [passage(`evidence-cam-${index}`, "method", "We use CAM.")],
		}),
	);
	const rowPaper = paperCoverage({
		...hardening,
		id: "manual-fgsm",
		evidence: [passage("evidence-fgsm", "result", "FGSM lowers accuracy.")],
	});
	const draft = draftGapFromCell(
		{ rowFacet: "attack", columnFacet: "explainer" },
		{ row: "FGSM", column: "CAM" },
		[...columnPapers, rowPaper],
	);
	assert.equal(draft.sourceIds.length, 6);
	assert.equal(draft.sourceIds.includes("manual-fgsm"), true);
	assert.match(draft.description, /and 3 more papers\./);
});

test("LaTeX keys match the library's BibTeX export", () => {
	const older = { ...hardening, id: "manual-older", year: 2023 };
	const twin = { ...hardening, id: "manual-twin" };
	const papers = [older, hardening, twin];
	const keys = bibtexKeys(papers);
	const bib = papersToBibtex([...papers].sort((a, b) => b.year - a.year));
	for (const key of keys.values()) assert.match(bib, new RegExp(`\\{${key},`));
	assert.equal(keys.get(hardening.id), "abdukhamidov2024hardening");
	assert.equal(keys.get("manual-twin"), "abdukhamidov2024hardeninga");
	assert.equal(keys.get("manual-older"), "abdukhamidov2023hardening");
	assert.equal(bibtexKeys([{ ...hardening, id: "paper-1" }]).size, 0);
});

test("exports a related-work comparison table", () => {
	const facets = ["attack", "explainer", "model", "dataset"];
	const rows = comparisonRows(paperSources, experimentSources, facets);
	assert.deepEqual(
		rows.map((row) => row.label),
		["Abdukhamidov et al. (2024)", "This work"],
	);
	assert.deepEqual(rows[1].values.attack, ["FGSM"]);
	const latex = comparisonTableLatex(
		rows,
		facets,
		bibtexKeys([hardening]),
		new Date("2026-12-18T00:00:00Z"),
	);
	assert.match(latex, /^% Generated by Re:Gap on 2026-12-18/);
	assert.match(
		latex,
		/Abdukhamidov et al\.~\\cite\{abdukhamidov2024hardening\} & PGD, C\\&W, StAdv & CAM, Grad, RTS, MASK & ResNet-50, VGG-16, DenseNet-169, Inception-v3 & CIFAR-10, CIFAR-100, ImageNet \\\\/,
	);
	assert.match(
		latex,
		/This work & FGSM & Grad-CAM & ResNet-18 & CIFAR-10 \\\\/,
	);
	assert.equal(latex.split(">{\\raggedright\\arraybackslash}X").length - 1, 4);
	assert.equal(
		latex.split("{").length,
		latex.split("}").length,
		"braces are balanced",
	);
});

test("exports the matrix as LaTeX and CSV", () => {
	const matrix = buildCoverageMatrix({
		papers: paperSources,
		experiments: experimentSources,
		rowFacet: "attack",
		columnFacet: "explainer",
	});
	const latex = matrixLatex(matrix, bibtexKeys([hardening]));
	assert.match(latex, /Attack & CAM & Grad-CAM & Grad & RTS & MASK \\\\/);
	assert.match(latex, /FGSM & -- & \$\\star\$ & -- & -- & -- \\\\/);
	assert.match(
		latex,
		/C\\&W & \\cite\{abdukhamidov2024hardening\} & -- & \\cite/,
	);
	const csv = matrixCsv(matrix).split("\r\n");
	assert.equal(
		csv[0],
		'"Attack \\ Explainer","CAM","Grad-CAM","Grad","RTS","MASK"',
	);
	assert.equal(csv[1], '"FGSM","","This work (4 experiments)","","",""');
	assert.match(csv[2], /^"PGD","Abdukhamidov et al\. \(2024\)",""/);
	assert.equal(csvField('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
});
