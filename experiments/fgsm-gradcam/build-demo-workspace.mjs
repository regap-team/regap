// Builds the ready-to-import demo workspace for the final presentation:
// Paper (Hardening IDLS, TDSC 2024) → source-checked passages → gap → the four
// FGSM experiments with their logged Grad-CAM results.
//
// Every quote below is copied verbatim from the published PDF (IEEE TDSC 21(4),
// pp. 3963–3964 and 3968); only line-break hyphenation has been joined. Do not
// edit a quote without re-checking it against the PDF. The method passages
// also feed the Coverage matrix (attacks, interpreters, models, datasets).
//
// Usage: node --experimental-strip-types experiments/fgsm-gradcam/build-demo-workspace.mjs
// Input:  results/regap/regap-workspace-fgsm-gradcam.json (from fgsm_gradcam.py)
// Output: results/regap/regap-demo-workspace.json
import { readFileSync, writeFileSync } from "node:fs";

import { parseWorkspaceExport } from "../../apps/web/lib/research-data.ts";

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

const [baseGap] = source.customGaps;
const gap = {
	...baseGap,
	sourceIds: [paperId],
	evidenceIds: passages.map((passage) => passage.id),
	nextStep:
		"Compare against PGD and an explanation-targeted attack (AdvEdge-style) on the same 1,000-image subset, and check whether a multi-interpreter check flags the stealthy flips.",
};

const workspace = {
	...source,
	customPapers: [paper],
	customGaps: [gap],
};

// Validate with the app's own import parser before writing.
const parsed = parseWorkspaceExport(workspace);
const out = new URL("regap-demo-workspace.json", dir);
writeFileSync(out, `${JSON.stringify(workspace, null, 1)}\n`);
console.log(
	`Wrote ${out.pathname}: ${parsed.customPapers.length} paper, ${passages.length} passages, ${parsed.customGaps.length} gap, ${parsed.experiments.length} experiments`,
);
