// Builds the ready-to-import demo workspace for the final presentation:
// Papers → source-checked passages → a reviewed gap → the four FGSM
// experiments with their logged Grad-CAM results.
//
// 1. Hardening IDLS (Abdukhamidov et al., IEEE TDSC 21(4), 2024), the paper the
//    case study starts from. Quotes are verbatim from the published PDF
//    (pp. 3963–3964 and 3968).
// 2. Generalizing Adversarial Explanations with Grad-CAM (Chakraborty et al.,
//    CVPR Workshops 2022), prior work the gap review found. Quotes are verbatim
//    from the CVF open-access PDF; pages are the ones printed in that PDF
//    (IEEE Xplore lists the paper as pp. 186–192).
//
// Only line-break hyphenation has been joined. Do not edit a quote without
// re-checking it against its PDF. The method and result passages also feed the
// Coverage matrix (attacks, interpreters, models, datasets, metrics).
//
// The gap carries the review that found the prior work: a "revise" decision,
// the edit that narrowed the question to 32×32 images (kept in its version
// history), then a "retain" decision on the narrowed question.
//
// Each experiment gets its run setup (Reproducibility card) from the setup
// block of results/metrics.json, its ε from its own logged results, the
// commit that added metrics.json together with the script that wrote it, and
// the command in README.md's "Reproduce" section (10 epochs and 100 images per
// class, as training_log.json and metrics.json record).
//
// Usage: node --experimental-strip-types experiments/fgsm-gradcam/build-demo-workspace.mjs
// Input:  results/regap/regap-workspace-fgsm-gradcam.json (from fgsm_gradcam.py)
//         results/metrics.json, and the git history (not a shallow clone)
// Output: results/regap/regap-demo-workspace.json
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

import {
	setupCompleteness,
	setupFromMetrics,
} from "../../apps/web/lib/experiment-setup.ts";
import {
	currentGapReview,
	parseWorkspaceExport,
} from "../../apps/web/lib/research-data.ts";
import { epsilonSummary } from "../../apps/web/lib/results-import.ts";
import {
	diffGapSnapshots,
	experimentSnapshot,
	gapSnapshot,
} from "../../apps/web/lib/version-history.ts";

const dir = new URL("./results/regap/", import.meta.url);
const source = JSON.parse(
	readFileSync(new URL("regap-workspace-fgsm-gradcam.json", dir), "utf8"),
);
const at = source.exportedAt;

const paperId = "manual-hardening-idls-tdsc-2024";
const passages = [
	{
		id: "evidence-hardening-abstract-susceptible",
		kind: "claim",
		quote:
			"Similar to prediction models, interpretation models are also susceptible to adversarial inputs.",
		location: "p. 3963, Abstract",
		note: "The paper's premise: an explanation (heatmap) is itself an attack surface, not only the classifier.",
	},
	{
		id: "evidence-hardening-intro-fool-both",
		kind: "claim",
		quote:
			"However, interpretability is also vulnerable to adversarial modification. It is both possible and practical to create an adversarial input to fool the target DNN model and its coupled interpretation model simultaneously.",
		location: "p. 3963, Sec. I Introduction",
		note: "Motivates our question: does a plain FGSM attack, which ignores the interpreter, already leave Grad-CAM looking plausible?",
	},
	{
		id: "evidence-hardening-intro-indistinguishable",
		kind: "result",
		quote:
			"Dual adversarial examples generate interpretation maps indistinguishable from their benign interpretation maps.",
		location: "p. 3963, Sec. I Introduction (Fig. 1)",
		note: "Shown for attacks that target the interpreter (ResNet-50 + CAM). Our case study measures the untargeted baseline with SSIM between clean and perturbed Grad-CAM maps.",
	},
	{
		id: "evidence-hardening-related-expected-differ",
		kind: "claim",
		quote:
			"The interpretation of adversarial inputs is expected to differ remarkably from the interpretation of their benign inputs.",
		location: "p. 3964, Sec. II Related Work",
		note: "The assumption our experiment tests directly: if it held for FGSM, the clean-vs-perturbed heatmap SSIM would be low on flipped predictions.",
	},
	{
		id: "evidence-hardening-contrib-frameworks",
		kind: "method",
		quote:
			"We implement our attacks on three frameworks (i.e., PGD, C&W, and StAdv) and evaluate the performance using ImageNet, CIFAR-100, and CIFAR-10 datasets.",
		location: "p. 3964, Sec. I Our Contribution",
		note: "Places our scope (CIFAR-10) inside the paper's evaluation; FGSM, the single-step attack we use, is not one of the three frameworks.",
	},
	{
		id: "evidence-hardening-contrib-interpreters",
		kind: "method",
		quote:
			"We evaluate attacks against various DNNs and interpreters (e.g., Grad, CAM, RTS, and MASK).",
		location: "p. 3964, Sec. I Our Contribution",
		note: "The four interpreters the paper attacks. Grad-CAM, the explainer in our case study, is not one of them.",
	},
	{
		id: "evidence-hardening-setup-models",
		kind: "method",
		quote:
			"The study employs four state-of-the-art pre-trained DNN models, ResNet-50 [2], DenseNet-169 [36], VGG-16 [37], and Inception-V3 [38] which demonstrate 22.85%, 22.08%, 24.40%, and 21.20% top-1 error rates on the ImageNet dataset, respectively.",
		location: "p. 3968, Sec. V-A Experimental Settings",
		note: "The paper's target models are ImageNet-scale; our case study uses a CIFAR-10 ResNet-18.",
	},
];

const paper = {
	id: paperId,
	title:
		"Hardening Interpretable Deep Learning Systems: Investigating Adversarial Threats and Defenses",
	authors:
		"Eldor Abdukhamidov, Mohammed Abuhamad, Simon S. Woo, Eric Chan-Tin, Tamer Abuhmed",
	year: 2024,
	venue:
		"IEEE Transactions on Dependable and Secure Computing, 21(4), 3963–3976",
	summary:
		"Introduces AdvEdge and AdvEdge+, attacks that fool both a DNN classifier and its coupled interpreter, evaluated across four architectures and four interpreters, with an analysis of defenses.",
	limitation:
		"Studies interpreter-aware attacks; it does not isolate how much a standard single-step attack (FGSM) already disturbs Grad-CAM on its own.",
	doi: "10.1109/TDSC.2023.3341090",
	evidence: passages.map((passage) => ({
		...passage,
		verified: true,
		createdAt: at,
	})),
};

// Prior work found by the gap review: imported from OpenAlex search.
const priorWorkId = "imported-openalex-W4280520013";
const priorWorkFoundAt = "2026-12-18T13:19:00.000Z";
const passagesSavedAt = "2026-12-18T13:25:00.000Z";
const firstReviewAt = "2026-12-18T13:28:00.000Z";
const narrowedAt = "2026-12-18T13:32:00.000Z";
const secondReviewAt = "2026-12-18T13:36:00.000Z";

const priorWorkPassages = [
	{
		id: "evidence-chakraborty-abstract-fgsm-models",
		kind: "method",
		quote:
			"For our experiment, we study adversarial attacks on deep models such as VGG16, ResNet50, and ResNet101, and wide models such as InceptionNetv3 and XceptionNet using Fast Gradient Sign Method (FGSM).",
		location: "p. 187, Abstract",
		note: "Same attack as our case study. Their models are ImageNet-pretrained CNNs trained for face recognition; ours is a CIFAR-10 ResNet-18.",
	},
	{
		id: "evidence-chakraborty-abstract-nissim",
		kind: "method",
		quote:
			"These metrics are computed by comparing a Normalized Inverted Structural Similarity Index (NISSIM) metric of the Grad-CAM generated heatmap for samples from the original test set and samples from the adversarial test set.",
		location: "p. 187, Abstract",
		note: "Their measure is an inverted SSIM between clean and adversarial Grad-CAM maps, averaged over the test set. We report per-image SSIM and calibrate it against unrelated image pairs.",
	},
	{
		id: "evidence-chakraborty-abstract-consistent-shift",
		kind: "result",
		quote:
			"We observe a consistent shift in the region highlighted in the Grad-CAM heatmap, reflecting its participation to the decision making, across all models under adversarial attacks.",
		location: "p. 187, Abstract",
		note: "The prior answer to our broad question: FGSM does move Grad-CAM. It leaves open whether the move is visible per image at 32×32, where even unrelated images get similar maps.",
	},
	{
		id: "evidence-chakraborty-intro-threat-models",
		kind: "method",
		quote:
			"We generate results for both black-box attacks (attacks generated using ResNet50 and applied to all models) and a white-box attack (attacks generated for each model).",
		location: "p. 188, Sec. 1 Introduction",
		note: "Covers both threat models. Our case study is white-box only.",
	},
	{
		id: "evidence-chakraborty-pipeline-vggface2",
		kind: "method",
		quote:
			"For our case study, we will use a subset of 50 randomly chosen classes from VGGFace2 dataset.",
		location: "p. 189, Sec. 4.1 Case study pipeline",
		note: "Face identities, not CIFAR-10's 32×32 natural images.",
	},
];

const priorWork = {
	id: priorWorkId,
	title: "Generalizing Adversarial Explanations with Grad-CAM",
	authors:
		"Tanmay Chakraborty, Utkarsh Trehan, Khawla Mallat, Jean-Luc Dugelay",
	year: 2022,
	venue:
		"IEEE/CVF Conference on Computer Vision and Pattern Recognition Workshops (CVPRW)",
	summary:
		"Gradient-weighted Class Activation Mapping (Grad-CAM), is an example-based explanation method that provides a gradient activation heat map as an explanation for Convolution Neural Network (CNN) models. The drawback of this method is that it cannot be used to generalize CNN behaviour. In this paper, we present a novel method that extends Grad-CAM from example-based explanations to a method for explaining global model behaviour. This is achieved by introducing two new metrics, (i) Mean Observed Dissimilarity (MOD) and (ii) Variation in Dissimilarity (VID), for model generalization. These metrics are computed by comparing a Normalized Inverted Structural Similarity Index (NISSIM) metric of the Grad-CAM generated heatmap for samples from the original test set and samples from the adversarial test set. For our experiment, we study adversarial attacks on deep models such as VGG16, ResNet50, and ResNet101, and wide models such as InceptionNetv3 and XceptionNet using Fast Gradient Sign Method (FGSM). We then compute the metrics MOD and VID for the automatic face recognition (AFR) use case with the VGGFace2 dataset. We observe a consistent shift in the region highlighted in the Grad-CAM heatmap, reflecting its participation to the decision making, across all models under adversarial attacks. The proposed method can be used to understand adversarial attacks and explain the behaviour of black box CNN models for image analysis.",
	limitation:
		"Face recognition only, with ImageNet-pretrained models. Reports dissimilarity as averages over the test set (MOD, VID) and compares each adversarial heatmap only with its own clean heatmap, without a baseline of unrelated image pairs.",
	doi: "10.1109/cvprw56347.2022.00031",
	url: "https://openaccess.thecvf.com/content/CVPR2022W/ArtOfRobust/papers/Chakraborty_Generalizing_Adversarial_Explanations_With_Grad-CAM_CVPRW_2022_paper.pdf",
	provenance: {
		provider: "OpenAlex",
		sourceId: "https://openalex.org/W4280520013",
		retrievedAt: priorWorkFoundAt,
	},
	evidence: priorWorkPassages.map((passage) => ({
		...passage,
		verified: true,
		createdAt: passagesSavedAt,
	})),
};

// The gap as first written, before the review.
const [baseGap] = source.customGaps;
const original = {
	...baseGap,
	sourceIds: [paperId],
	evidenceIds: passages.map((passage) => passage.id),
	nextStep:
		"Compare against PGD and an explanation-targeted attack (AdvEdge-style) on the same 1,000-image subset, and check whether a multi-interpreter check flags the stealthy flips.",
};

// The same gap after the review narrowed it to the case the prior work leaves out.
const narrowed = {
	...original,
	title:
		"Do Grad-CAM explanations stay plausible under FGSM attacks on 32×32 images?",
	description:
		"Chakraborty et al. (2022) found that FGSM consistently shifts the region Grad-CAM highlights in face-recognition models, measured as an average over the test set. Their study does not cover low-resolution inputs such as 32×32 CIFAR-10 images, where Grad-CAM maps are coarse and even unrelated images can produce similar maps. This candidate asks whether, at that resolution, a fooled image's heatmap can still look like the clean one, so that a user relying on the heatmap would not notice the attack. Case study: ResNet-18 on a 1,000-image CIFAR-10 subset, calibrated against unrelated image pairs.",
	nextStep:
		"Read Sim and Song (2025), who detect attacks on CIFAR-10 ResNet-18 from Grad-CAM maps, to see whether they already answer this. Then compare against PGD and an explanation-targeted attack (AdvEdge-style) on the same 1,000-image subset, and check whether a multi-interpreter check flags the stealthy flips.",
	sourceIds: [paperId, priorWorkId],
	evidenceIds: [...passages, ...priorWorkPassages].map((passage) => passage.id),
};

const changes = diffGapSnapshots(gapSnapshot(original), gapSnapshot(narrowed));
const gap = {
	...narrowed,
	confidence: "Evidence reviewed",
	updatedAt: narrowedAt,
	history: [
		{
			id: "version-fgsm-gradcam-first",
			savedAt: original.updatedAt,
			summary: "Earliest saved version",
			snapshot: gapSnapshot(original),
		},
		{
			id: "version-fgsm-gradcam-narrowed",
			savedAt: narrowedAt,
			summary: `Changed ${changes.map((change) => change.label.toLowerCase()).join(", ")}`,
			snapshot: gapSnapshot(narrowed),
		},
	],
	reviews: [
		{
			id: "review-fgsm-gradcam-prior-work",
			decision: "revise",
			query: "FGSM Grad-CAM adversarial explanation",
			rationale:
				"Prior work already answers the broad question. The first OpenAlex result for this query, Chakraborty et al. (CVPR Workshops 2022), attacks VGG16, ResNet50, ResNet101, InceptionNetv3 and XceptionNet with FGSM on VGGFace2 faces and reports a consistent shift in the region Grad-CAM highlights across all models (p. 187). So whether FGSM moves Grad-CAM is not open. Their study covers face recognition only, reports averages over the test set, and compares each adversarial heatmap only with its own clean heatmap. Revise the candidate to what it leaves out: low-resolution 32×32 inputs, judged per image against a baseline of unrelated image pairs.",
			sourceIds: [paperId, priorWorkId],
			createdAt: firstReviewAt,
		},
		{
			id: "review-fgsm-gradcam-narrowed",
			decision: "retain",
			query:
				"adversarial examples Grad-CAM saliency similarity; interpretation of adversarial examples Grad-CAM heatmap change",
			rationale:
				"Retained with the narrower scope. Two more searches found work that fools interpreters (Heo et al., NeurIPS 2019; Subramanya et al., 2018) and work that explains or detects attacks with saliency maps (Gu and Tresp, 2019; Sim and Song, Systems 2025). Judging by their abstracts, none measures whether a single fooled 32×32 image keeps a plausible Grad-CAM against a baseline of unrelated image pairs. Our case study points to an answer: on CIFAR-10 with ResNet-18, flipped predictions keep a mean CAM SSIM of 0.65 to 0.68, close to the 0.674 of unrelated image pairs, and 31% of images fooled at ε = 8/255 keep SSIM ≥ 0.8, close to the 29.5% of unrelated pairs. Remaining uncertainty: Sim and Song detect attacks on CIFAR-10 ResNet-18 from Grad-CAM maps and have not been read in full; the evidence covers one model and one dataset; SSIM on upsampled coarse maps may be the wrong measure. Retaining does not claim novelty.",
			sourceIds: [paperId, priorWorkId],
			createdAt: secondReviewAt,
		},
	],
};

// ---- Run setups for the four experiments (Reproducibility card)
const setupAt = "2026-12-19T10:30:00.000Z";
const metrics = JSON.parse(
	readFileSync(new URL("./results/metrics.json", import.meta.url), "utf8"),
);
const metricsCommit = execFileSync(
	"git",
	["log", "--diff-filter=A", "--format=%H", "-1", "--", "results/metrics.json"],
	{ cwd: new URL(".", import.meta.url), encoding: "utf8" },
).trim();
if (!/^[0-9a-f]{40}$/.test(metricsCommit))
	throw new Error(
		"Could not find the commit that added results/metrics.json. Run this in a full clone.",
	);
const runCommand = "python fgsm_gradcam.py all --epochs 10 --per-class 100";
if (
	!readFileSync(new URL("./README.md", import.meta.url), "utf8").includes(
		runCommand,
	)
)
	throw new Error(
		"README.md no longer documents the command used for these results.",
	);

const experiments = source.experiments.map((experiment) => {
	const { setup: fromMetrics } = setupFromMetrics(metrics, {
		epsilon: epsilonSummary(experiment.results ?? []),
		now: setupAt,
	});
	const setup = {
		...fromMetrics,
		code: metricsCommit,
		command: runCommand,
		software: `${fromMetrics.software}; other packages pinned in requirements.txt`,
		source: `${fromMetrics.source}; commit and command from the repository`,
	};
	if (setupCompleteness(setup).missing.length > 0)
		throw new Error(`${experiment.id} is missing run setup items.`);
	const id = experiment.id.replace(/^experiment-/, "");
	return {
		...experiment,
		setup,
		history: [
			{
				id: `version-${id}-created`,
				savedAt: experiment.createdAt,
				summary: "Created from fgsm_gradcam.py results",
				snapshot: experimentSnapshot(experiment),
			},
			{
				id: `version-${id}-setup`,
				savedAt: setupAt,
				summary: "Filled run setup from metrics.json",
				snapshot: experimentSnapshot({ ...experiment, setup }),
			},
		],
	};
});

const workspace = {
	...source,
	exportedAt: setupAt,
	customPapers: [paper, priorWork],
	customGaps: [gap],
	experiments,
};

// Validate with the app's own import parser before writing.
const parsed = parseWorkspaceExport(workspace);
const [parsedGap] = parsed.customGaps;
if (currentGapReview(parsedGap)?.decision !== "retain")
	throw new Error("The demo gap must end on a current retain decision.");
const out = new URL("regap-demo-workspace.json", dir);
writeFileSync(out, `${JSON.stringify(workspace, null, 1)}\n`);
console.log(
	`Wrote ${out.pathname}: ${parsed.customPapers.length} papers, ${passages.length + priorWorkPassages.length} passages, ${parsed.customGaps.length} gap (${gap.reviews.length} reviews), ${parsed.experiments.length} experiments with run setups (code ${metricsCommit.slice(0, 7)})`,
);
