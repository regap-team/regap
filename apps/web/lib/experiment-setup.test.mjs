import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
	changedSetupFields,
	inlineLabel,
	isExperimentSetup,
	newerSetup,
	setupCompleteness,
	setupFromForm,
	setupFromMetrics,
} from "./experiment-setup.ts";
import { isExperiment, parseWorkspaceExport } from "./research-data.ts";
import { epsilonSummary } from "./results-import.ts";
import { latexEscape, setupLatex, setupMarkdown } from "./setup-export.ts";
import {
	diffExperimentSnapshots,
	isExperimentVersion,
	withExperimentVersion,
} from "./version-history.ts";
import { mergeWorkspaces } from "./workspace-merge.ts";

const metrics = JSON.parse(
	readFileSync(
		new URL(
			"../../../experiments/fgsm-gradcam/results/metrics.json",
			import.meta.url,
		),
		"utf8",
	),
);

const now = "2026-12-19T10:00:00.000Z";

const experiment = {
	id: "experiment-fgsm-eps-8",
	gapId: "gap-custom-fgsm",
	title: "FGSM ε = 8/255 vs. Grad-CAM",
	hypothesis: "Predictions flip while Grad-CAM stays similar.",
	baseline: "Clean accuracy.",
	metric: "Flip rate and CAM SSIM.",
	status: "complete",
	createdAt: "2026-12-03T20:57:40.000Z",
};

test("metrics.json from the FGSM experiment fills the run setup", () => {
	const { setup, filled } = setupFromMetrics(metrics, {
		epsilon: "8/255",
		now,
	});
	assert.equal(setup.dataset, "CIFAR-10 test split");
	assert.equal(setup.subset, "1000 images, 100 per class, seed 0");
	assert.equal(
		setup.subsetHash,
		"sha1:5dc9861d1f7273e316abd65e96d1cebfc43ac92c",
	);
	assert.equal(
		setup.checkpoint,
		"fca1b009ed1641cdac11337099ec9ceb66962c7329c1359eace8ea2295237223",
	);
	assert.match(setup.model, /^ResNet-18/);
	assert.match(setup.attack, /^FGSM, untargeted/);
	assert.match(setup.explainer, /^Grad-CAM on layer4/);
	assert.match(setup.control, /random \+\/-eps sign noise/);
	assert.equal(setup.seed, "0");
	assert.equal(setup.epsilon, "8/255");
	assert.equal(
		setup.software,
		"Python 3.13.18, PyTorch 2.15.0+cu132, torchvision 0.29.2+cu132",
	);
	assert.equal(setup.hardware, "CPU");
	assert.equal(setup.source, "metrics.json, generated 2026-12-03 20:57 UTC");
	assert.equal(setup.updatedAt, now);
	assert.equal(filled.includes("epsilon"), false, "ε came from the results");
	assert.equal(filled.length, 11);
	assert.ok(isExperimentSetup(setup));

	const score = setupCompleteness(setup);
	assert.deepEqual([score.recorded, score.required], [11, 13]);
	assert.deepEqual(
		score.missing.map((field) => field.label),
		["Code commit", "Command"],
	);
});

test("an import keeps values the file lacks and replaces the ones it has", () => {
	const existing = setupFromForm(
		{ code: "895e5b2", seed: "7", dataset: "CIFAR-10" },
		{ now: "2026-12-18T00:00:00.000Z" },
	);
	const { setup } = setupFromMetrics(
		{ setup: { seed: 0, device: "cuda:0", git_commit: "" } },
		{ existing, now },
	);
	assert.equal(setup.code, "895e5b2", "an empty value in the file is ignored");
	assert.equal(setup.dataset, "CIFAR-10");
	assert.equal(setup.seed, "0");
	assert.equal(setup.hardware, "GPU (cuda:0)");
	assert.deepEqual(changedSetupFields(existing, setup), ["Seed", "Hardware"]);
});

test("a bare setup object, a numeric ε and a SHA-256 subset hash are read", () => {
	const { setup } = setupFromMetrics(
		{
			dataset: "ImageNet val",
			epsilon: 4 / 255,
			subset_indices_sha256: "ab".repeat(32),
			command: "python run.py --eps 4",
			software: "see requirements.txt",
			torch: "2.15.0",
		},
		{ now },
	);
	assert.equal(setup.epsilon, "4/255");
	assert.equal(setup.subsetHash, `sha256:${"ab".repeat(32)}`);
	assert.equal(setup.software, "see requirements.txt");
	assert.equal(setup.command, "python run.py --eps 4");
	assert.equal(setup.source, "metrics.json");
});

test("a file without any setup information is refused", () => {
	assert.throws(() => setupFromMetrics({ results: {} }), /no run setup/);
	assert.throws(() => setupFromMetrics([1, 2]), /not a JSON object/);
});

test("stored setups are validated", () => {
	assert.ok(isExperimentSetup({ updatedAt: now }));
	assert.ok(isExperimentSetup({ updatedAt: now, seed: "0", later: 1 }));
	assert.equal(isExperimentSetup({ seed: "0" }), false);
	assert.equal(isExperimentSetup({ updatedAt: "soon", seed: "0" }), false);
	assert.equal(isExperimentSetup({ updatedAt: now, seed: "  " }), false);
	assert.equal(isExperimentSetup({ updatedAt: now, seed: 0 }), false);
	assert.equal(
		isExperimentSetup({ updatedAt: now, seed: "1".repeat(101) }),
		false,
	);

	const form = setupFromForm(
		{ dataset: "  CIFAR-10  ", seed: "", command: "x".repeat(2000) },
		{ source: " Entered by hand ", now },
	);
	assert.deepEqual(Object.keys(form).sort(), [
		"command",
		"dataset",
		"source",
		"updatedAt",
	]);
	assert.equal(form.dataset, "CIFAR-10");
	assert.equal(form.command.length, 1000);
	assert.equal(form.source, "Entered by hand");
});

test("backups with a run setup import, and older backups still do", () => {
	const setup = setupFromMetrics(metrics, { epsilon: "8/255", now }).setup;
	const backup = (experiments) => ({
		format: "regap-local-export",
		version: 3,
		exportedAt: now,
		customPapers: [],
		customGaps: [],
		savedGapIds: [],
		experiments,
	});
	assert.equal(
		parseWorkspaceExport(
			backup([{ ...experiment, setup }]),
			[],
			[experiment.gapId],
		).experiments[0].setup.seed,
		"0",
	);
	assert.ok(parseWorkspaceExport(backup([experiment]), [], [experiment.gapId]));
	assert.equal(
		isExperiment({ ...experiment, setup: { ...setup, seed: "" } }),
		false,
	);
	assert.throws(
		() =>
			parseWorkspaceExport(
				backup([{ ...experiment, setup: { seed: "0" } }]),
				[],
				[experiment.gapId],
			),
		/not a valid/,
	);
});

test("saving a setup is a version whose diff counts the recorded items", () => {
	const setup = setupFromMetrics(metrics, { epsilon: "8/255", now }).setup;
	const before = withExperimentVersion(undefined, experiment, {
		now: "2026-12-03T20:57:40.000Z",
	});
	const after = withExperimentVersion(
		before,
		{ ...before, setup },
		{ now, summary: "Filled run setup from metrics.json" },
	);
	assert.equal(after.history.length, 2);
	const [first, second] = after.history;
	assert.equal(first.snapshot.setupRecorded, undefined);
	assert.equal(second.snapshot.setupRecorded, 11);
	assert.equal(second.summary, "Filled run setup from metrics.json");
	assert.ok(isExperimentVersion(first));
	assert.ok(isExperimentVersion(second));
	assert.equal(
		isExperimentVersion({
			...second,
			snapshot: { ...second.snapshot, setupRecorded: -1 },
		}),
		false,
	);
	assert.deepEqual(diffExperimentSnapshots(first.snapshot, second.snapshot), [
		{ label: "Run setup items", before: "0", after: "11" },
	]);
});

test("a merge keeps the newer run setup and counts a setup-only change", () => {
	const older = setupFromForm({ seed: "0" }, { now: "2026-12-18T00:00:00Z" });
	const newer = setupFromForm(
		{ seed: "0", code: "895e5b2" },
		{ now: "2026-12-19T00:00:00Z" },
	);
	assert.equal(newerSetup(older, newer), newer);
	assert.equal(newerSetup(newer, older), newer);
	assert.equal(newerSetup(undefined, older), older);
	assert.equal(newerSetup(older, undefined), older);

	const records = (setup) => ({
		customPapers: [],
		customGaps: [],
		savedGapIds: [],
		experiments: [{ ...experiment, ...(setup ? { setup } : {}) }],
	});
	const pulled = mergeWorkspaces(records(older), records(newer));
	assert.equal(pulled.workspace.experiments[0].setup, newer);
	assert.equal(pulled.report.experiments.updated, 1);

	const kept = mergeWorkspaces(records(newer), records(older));
	assert.equal(kept.workspace.experiments[0].setup, newer);
	assert.equal(kept.report.experiments.updated, 0);

	const added = mergeWorkspaces(records(undefined), records(older));
	assert.equal(added.workspace.experiments[0].setup, older);
});

test("the Markdown table lists every item and flags what is missing", () => {
	const setup = setupFromForm(
		{
			dataset: "CIFAR-10 | test",
			checkpoint: "fca1b009",
			command: "python run.py --tag `a`",
		},
		{ source: "metrics.json", now },
	);
	const markdown = setupMarkdown(setup, {
		title: "FGSM ε = 8/255",
		heading: "###",
	});
	const lines = markdown.split("\n");
	assert.equal(lines[0], "### Reproducibility: FGSM ε = 8/255");
	assert.ok(lines.includes("| Dataset | CIFAR-10 \\| test |"));
	assert.ok(lines.includes("| Checkpoint SHA-256 | `fca1b009` |"));
	assert.ok(lines.includes("| Command | `` python run.py --tag `a` `` |"));
	assert.ok(lines.includes("| Seed | _not recorded_ |"));
	// header, separator and one row per item
	assert.equal(lines.filter((line) => line.startsWith("| ")).length, 16);
	assert.match(
		markdown,
		/3 of 13 required items recorded \(missing: subset, .*hardware\)\. Source: metrics\.json\./,
	);
	assert.equal(setupMarkdown(undefined).split("\n")[0], "#### Reproducibility");
});

test("labels read naturally inside a sentence and keep their acronyms", () => {
	assert.equal(inlineLabel("Code commit"), "code commit");
	assert.equal(inlineLabel("Budget (ε)"), "budget (ε)");
	assert.equal(inlineLabel("Checkpoint SHA-256"), "checkpoint SHA-256");
	assert.equal(inlineLabel("SHA-256 of the subset"), "SHA-256 of the subset");
	assert.match(
		setupMarkdown(setupFromForm({ dataset: "CIFAR-10" }, { now })),
		/missing: subset, subset hash, model, checkpoint SHA-256, attack, budget \(ε\),/,
	);
});

test("the LaTeX table escapes text, maps symbols and lets hashes wrap", () => {
	assert.equal(
		latexEscape("50% of x_1 & y#2 {a} $5 ~ ^ \\ <b> |"),
		"50\\% of x\\_1 \\& y\\#2 \\{a\\} \\$5 \\textasciitilde{} \\textasciicircum{} \\textbackslash{} \\textless{}b\\textgreater{} \\textbar{}",
	);
	assert.equal(
		latexEscape("ε = 8/255, ±ε, SSIM ≥ 0.8, 3×3 – done…"),
		"$\\varepsilon$ = 8/255, $\\pm$$\\varepsilon$, SSIM $\\geq$ 0.8, 3$\\times$3 -- done\\ldots{}",
	);

	const { setup } = setupFromMetrics(metrics, { epsilon: "8/255", now });
	const latex = setupLatex(
		{ id: "experiment-fgsm-gradcam-eps-8-255", title: experiment.title },
		setup,
	);
	assert.match(latex, /\\label\{tab:repro-fgsm-gradcam-eps-8-255\}/);
	assert.match(
		latex,
		/\\caption\{Reproducibility details: FGSM \$\\varepsilon\$ = 8\/255 vs\. Grad-CAM\.\}/,
	);
	assert.match(
		latex,
		/Checkpoint SHA-256 & \\raggedright \\texttt\{fca1b009\\allowbreak\{\}ed1641cd\\allowbreak\{\}/,
	);
	assert.match(
		latex,
		/Code commit & \\raggedright \\emph\{not recorded\}\\tabularnewline\n/,
	);
	assert.match(latex, /Seed & \\raggedright \\texttt\{0\}\\tabularnewline\n/);
	assert.match(
		latex,
		/^% Reproducibility details exported from ReGap\. 11 of 13/,
	);
	assert.match(
		latex,
		/\\begin\{tabular\}[\s\S]*\\bottomrule\n {2}\\end\{tabular\}/,
	);
	assert.doesNotMatch(latex, /[ε×±≥]/u, "no raw Unicode symbols are left");
});

test("ε labels summarise the budgets an experiment logged", () => {
	assert.equal(epsilonSummary([]), undefined);
	assert.equal(
		epsilonSummary([
			{ epsilon: 8 / 255 },
			{ epsilon: 2 / 255 },
			{ epsilon: 8 / 255 },
		]),
		"2/255, 8/255",
	);
	assert.equal(epsilonSummary([{ epsilon: 0.03 }]), "0.0300");
});
