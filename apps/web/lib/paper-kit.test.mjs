import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { readFileSync } from "node:fs";
import test from "node:test";

import { paperToBibtex } from "./citations.ts";
import { texAscii } from "./latex.ts";
import { buildPaperKit, citePage } from "./paper-kit.ts";
import { summarizeResults } from "./research-data.ts";
import { buildTraceChains } from "./traceability.ts";
import { bytesToBase64, crc32, createZip } from "./zip.ts";

const demo = JSON.parse(
	readFileSync(
		new URL(
			"../../../experiments/fgsm-gradcam/results/regap/regap-demo-workspace.json",
			import.meta.url,
		),
		"utf8",
	),
);
const generatedAt = new Date("2026-12-19T11:00:00Z");

function demoKit(workspace = demo) {
	const [chain] = buildTraceChains(
		workspace.customPapers,
		workspace.customGaps,
		workspace.experiments,
	);
	return buildPaperKit(chain, {
		libraryPapers: workspace.customPapers,
		generatedAt,
	});
}

function file(kit, path) {
	const found = kit.files.find((item) => item.path === path);
	assert.ok(found, `${path} is in the kit`);
	return found.content;
}

/** Reads a stored (uncompressed) zip back through its central directory. */
function readZip(bytes) {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const end = bytes.length - 22;
	assert.equal(view.getUint32(end, true), 0x06054b50);
	const count = view.getUint16(end + 10, true);
	let at = view.getUint32(end + 16, true);
	const decoder = new TextDecoder();
	const files = [];
	for (let index = 0; index < count; index += 1) {
		assert.equal(view.getUint32(at, true), 0x02014b50);
		assert.equal(view.getUint16(at + 8, true) & 0x0800, 0x0800, "UTF-8 name");
		const crc = view.getUint32(at + 16, true);
		const size = view.getUint32(at + 24, true);
		const nameLength = view.getUint16(at + 28, true);
		const offset = view.getUint32(at + 42, true);
		const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
		assert.equal(view.getUint32(offset, true), 0x04034b50);
		const start = offset + 30 + view.getUint16(offset + 26, true);
		const data = bytes.subarray(start, start + size);
		assert.equal(crc32(data), crc, `${name} checksum`);
		files.push({ name, text: decoder.decode(data) });
		at += 46 + nameLength;
	}
	return files;
}

test("the zip writer stores files that read back with matching checksums", () => {
	assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
	const zip = createZip(
		[
			{ path: "main.tex", content: "\\documentclass{article}\n" },
			{ path: "sections/related-work.tex", content: "Gödel, ε ≥ 0\n" },
			{ path: "empty.txt", content: "" },
		],
		new Date(2026, 11, 19, 19, 30),
	);
	assert.deepEqual(readZip(zip), [
		{ name: "main.tex", text: "\\documentclass{article}\n" },
		{ name: "sections/related-work.tex", text: "Gödel, ε ≥ 0\n" },
		{ name: "empty.txt", text: "" },
	]);
	assert.equal(
		Buffer.from(bytesToBase64(zip), "base64").toString("hex"),
		Buffer.from(zip).toString("hex"),
	);
});

test("BibTeX for the kit spells accents and symbols as TeX commands", () => {
	assert.equal(texAscii("Gödel"), 'G{\\"{o}}del');
	assert.equal(texAscii("Łukasz Ćwikła"), "{\\L}ukasz {\\'{C}}wik{\\l}a");
	assert.equal(texAscii("naïve Nguyễn"), 'na{\\"{\\i}}ve Nguy{\\~{\\^{e}}}n');
	assert.equal(
		texAscii("ε-robust ℓ∞ – 32×32"),
		"{$\\varepsilon$}-robust {$\\ell$}{$\\infty$} -- 32{$\\times$}32",
	);
	assert.equal(texAscii("e\u0301"), "{\\'{e}}", "decomposed input");
	assert.equal(texAscii("한"), "?");
	const paper = {
		id: "manual-x",
		title: "ε-Robust Saliency for Gödel's 50% Case",
		authors: "Zoë Müller, Ana Ðurić",
		year: 2025,
		venue: "Proceedings of the IEEE Symposium on Security and Privacy",
		summary: "",
		limitation: "",
	};
	const ascii = paperToBibtex(paper, "muller2025robust", { ascii: true });
	assert.match(ascii, /^@inproceedings\{muller2025robust,/);
	assert.match(
		ascii,
		/title = \{\{\{\$\\varepsilon\$\}-Robust Saliency for G\{\\"\{o\}\}del's 50\\% Case\}\}/,
	);
	assert.match(
		ascii,
		/author = \{Zo\{\\"\{e\}\} M\{\\"\{u\}\}ller and Ana Duri\{\\'\{c\}\}\}/,
	);
	assert.match(ascii, /^[\x20-\x7e\n]+$/, "pure ASCII");
	assert.match(
		paperToBibtex(paper, "muller2025robust"),
		/Zoë Müller/,
		"the library export keeps Unicode",
	);
});

test("page locations become \\cite page notes", () => {
	assert.equal(citePage("p. 3963, Abstract"), "p.~3963");
	assert.equal(citePage("pp. 187–189, Sec. 4"), "pp.~187--189");
	assert.equal(citePage("p.12"), "p.~12");
	assert.equal(citePage("page 7"), "p.~7");
	assert.equal(citePage("Sec. 3, Fig. 2"), undefined);
});

test("the demo kit cites every linked passage verbatim with its page", () => {
	const kit = demoKit();
	assert.deepEqual(
		kit.files.map((item) => item.path),
		[
			"main.tex",
			"references.bib",
			"sections/related-work.tex",
			"sections/research-gap.tex",
			"sections/experiments.tex",
			"tables/comparison.tex",
			"tables/results.tex",
			"appendix/reproducibility.tex",
			"README.md",
		],
	);
	assert.equal(
		kit.fileName,
		"regap-paper-kit-do-grad-cam-explanations-stay-plausible.zip",
	);
	assert.deepEqual(
		{ papers: kit.papers, quotes: kit.quotes, experiments: kit.experiments },
		{ papers: 2, quotes: 12, experiments: 4 },
	);

	const related = file(kit, "sections/related-work.tex");
	// Oldest paper first, and its passages in page order.
	assert.ok(
		related.indexOf("\\cite{chakraborty2022generalizing}") <
			related.indexOf("\\cite{abdukhamidov2024hardening}"),
	);
	assert.match(
		related,
		/\\item \\textit\{Claim\.\} ``Similar to prediction models, interpretation models are also susceptible to adversarial inputs\.''~\\cite\[p\.~3963\]\{abdukhamidov2024hardening\}/,
	);
	assert.match(related, /\(i\.e\., PGD, C\\&W, and StAdv\)/);
	assert.match(related, /~\\cite\[p\.~3968\]\{abdukhamidov2024hardening\}/);
	assert.equal(related.match(/\\item /g)?.length, 12);
	assert.match(related, /\\input\{tables\/comparison\}/);

	const bib = file(kit, "references.bib");
	assert.match(bib, /@article\{abdukhamidov2024hardening,/);
	assert.match(bib, /@inproceedings\{chakraborty2022generalizing,/);
	assert.match(bib, /pages = \{3963--3976\}/);
	for (const line of bib.split("\n").filter((line) => !line.startsWith("%")))
		assert.match(line, /^[\x20-\x7e]*$/, `ASCII BibTeX: ${line}`);

	const main = file(kit, "main.tex");
	assert.match(
		main,
		/\\title\{Do Grad-CAM explanations stay plausible under FGSM attacks on 32\$\\times\$32 images\?\}/,
	);
	for (const input of [
		"sections/related-work",
		"sections/research-gap",
		"sections/experiments",
		"appendix/reproducibility",
	])
		assert.match(main, new RegExp(`\\\\input\\{${input}\\}`));
	assert.match(main, /\\bibliography\{references\}/);

	// Outside comments, every .tex file is ASCII, so pdfLaTeX never meets an
	// unknown Unicode character.
	for (const item of kit.files.filter((entry) => entry.path.endsWith(".tex")))
		for (const line of item.content.split("\n"))
			if (!/^\s*%/.test(line))
				assert.match(line, /^[\x20-\x7e\t]*$/, `${item.path}: ${line}`);
});

test("the demo kit's tables match the recorded results and run setups", () => {
	const kit = demoKit();
	const results = file(kit, "tables/results.tex");
	for (const experiment of demo.experiments) {
		const summary = summarizeResults(experiment.results);
		const shift = summary.meanConfidenceShift * 100;
		assert.ok(
			results.includes(
				` & ${summary.samples} & ${(summary.flipRate * 100).toFixed(1)}\\% & ${shift < 0 ? "$-$" : "+"}${Math.abs(shift).toFixed(1)} & ${summary.meanSimilarity.toFixed(3)} \\\\`,
			),
			experiment.title,
		);
	}
	assert.match(results, /Mean SSIM \\\\/);

	const appendix = file(kit, "appendix/reproducibility.tex");
	// The four FGSM runs differ only in ε, so they share one table.
	assert.equal(appendix.match(/\\begin\{table\}/g)?.length, 1);
	assert.match(
		appendix,
		/Budget \(\$\\varepsilon\$\) & \\raggedright 1\/255, 2\/255, 4\/255, 8\/255\\tabularnewline/,
	);
	assert.match(appendix, /13 of 13 required items recorded\./);
	assert.match(
		appendix,
		/\\texttt\{python fgsm\\_gradcam\.py all -\{\}-epochs 10 -\{\}-per-class 100\}/,
	);

	const comparison = file(kit, "tables/comparison.tex");
	assert.match(
		comparison,
		/Chakraborty et al\.~\\cite\{chakraborty2022generalizing\} & FGSM/,
	);
	assert.match(comparison, /This work & FGSM & Grad-CAM/);

	const gap = file(kit, "sections/research-gap.tex");
	assert.match(gap, /^% Recorded in ReGap as: Retained for investigation/);
	assert.match(gap, /% Review \d{4}-\d{2}-\d{2}, revise: /);
	assert.match(gap, /% Review \d{4}-\d{2}-\d{2}, retain: /);
	assert.match(
		file(kit, "README.md"),
		/2 papers, 12 quoted passages and 4 experiments/,
	);
});

test("the kit leaves out sample papers, flags unchecked quotes and splits differing setups", () => {
	const workspace = structuredClone(demo);
	const [hardening, chakraborty] = workspace.customPapers;
	const unchecked = hardening.evidence[0];
	unchecked.verified = false;
	chakraborty.evidence[0].location = "Sec. 4, Fig. 2";
	workspace.experiments[1].setup = {
		...workspace.experiments[1].setup,
		seed: "1",
	};
	delete workspace.experiments[2].setup;
	const gap = workspace.customGaps[0];
	gap.sourceIds = [...gap.sourceIds, "paper-sample-1"];
	const sample = {
		id: "paper-sample-1",
		title: "An illustrative record",
		authors: "Demo authors",
		year: 2023,
		venue: "Sample venue",
		summary: "",
		limitation: "",
	};
	const [chain] = buildTraceChains(
		[...workspace.customPapers, sample],
		workspace.customGaps,
		workspace.experiments,
	);
	const kit = buildPaperKit(chain, {
		libraryPapers: workspace.customPapers,
		generatedAt,
	});
	assert.equal(kit.skippedPapers, 1);
	assert.doesNotMatch(file(kit, "references.bib"), /illustrative/i);
	const related = file(kit, "sections/related-work.tex");
	assert.match(related, /NOT yet checked against the source/);
	assert.match(related, /''~\\cite\{chakraborty2022generalizing\}\n/);
	const appendix = file(kit, "appendix/reproducibility.tex");
	assert.equal(appendix.match(/\\begin\{table\}/g)?.length, 2);
	assert.match(appendix, /% No run setup recorded for: FGSM ε = 4\/255/);
	assert.match(
		file(kit, "README.md"),
		/1 illustrative sample paper was left out/,
	);
});

test("a gap without experiments gets no results table or appendix", () => {
	const workspace = structuredClone(demo);
	workspace.experiments = [];
	const kit = demoKit(workspace);
	const paths = kit.files.map((item) => item.path);
	assert.ok(!paths.includes("tables/results.tex"));
	assert.ok(!paths.includes("appendix/reproducibility.tex"));
	assert.doesNotMatch(file(kit, "main.tex"), /\\appendix/);
	assert.match(
		file(kit, "sections/experiments.tex"),
		/% No experiment is linked to this gap in ReGap yet\./,
	);
});

test("a gap with no linked papers gets no bibliography", () => {
	const workspace = structuredClone(demo);
	workspace.customGaps[0].sourceIds = [];
	workspace.customGaps[0].evidenceIds = [];
	const kit = demoKit(workspace);
	assert.ok(!kit.files.some((item) => item.path === "references.bib"));
	assert.doesNotMatch(file(kit, "main.tex"), /^\\bibliography/m);
	assert.doesNotMatch(file(kit, "README.md"), /references\.bib` \|/);
	assert.equal(kit.papers, 0);
});
