import assert from "node:assert/strict";
import test from "node:test";

import {
	bibtexAuthors,
	citationKey,
	escapeBibtex,
	formatReference,
	papersToBibtex,
	parseVenue,
} from "./citations.ts";
import { buildTraceReportHtml, escapeHtml } from "./trace-report.ts";
import { buildTraceChains } from "./traceability.ts";

const hardening = {
	id: "manual-hardening",
	title:
		"Hardening Interpretable Deep Learning Systems: Investigating Adversarial Threats and Defenses",
	authors:
		"Eldor Abdukhamidov, Mohammed Abuhamad, Simon S. Woo, Eric Chan-Tin, Tamer Abuhmed",
	year: 2024,
	venue:
		"IEEE Transactions on Dependable and Secure Computing, 21(4), 3963–3976",
	summary: "",
	limitation: "",
	doi: "10.1109/TDSC.2023.3341090",
	evidence: [
		{
			id: "evidence-1",
			kind: "claim",
			quote:
				"Interpretation models are also susceptible to <adversarial> inputs.",
			location: "p. 3963, Abstract",
			note: "",
			verified: true,
			createdAt: "2026-12-01T00:00:00.000Z",
		},
	],
};

test("BibTeX entries carry parsed venue fields and escaped text", () => {
	assert.deepEqual(parseVenue(hardening.venue, 2024), {
		journal: "IEEE Transactions on Dependable and Secure Computing",
		volume: "21",
		number: "4",
		pages: "3963--3976",
	});
	assert.deepEqual(parseVenue("Proc. ICLR, 2015", 2015), {
		journal: "Proc. ICLR, 2015",
	});
	assert.equal(escapeBibtex("R&D 100% _x_"), "R\\&D 100\\% \\_x\\_");
	assert.equal(bibtexAuthors("A. One, B. Two"), "A. One and B. Two");
	const bib = papersToBibtex([hardening]);
	assert.match(bib, /@article\{abdukhamidov2024hardening,/);
	assert.match(
		bib,
		/journal = \{IEEE Transactions on Dependable and Secure Computing\}/,
	);
	assert.match(bib, /pages = \{3963--3976\}/);
	assert.match(bib, /author = \{Eldor Abdukhamidov and Mohammed Abuhamad and/);
	assert.match(bib, /doi = \{10.1109\/TDSC.2023.3341090\}/);
});

test("citation keys stay unique and conference venues become inproceedings", () => {
	const taken = new Set();
	assert.equal(citationKey(hardening, taken), "abdukhamidov2024hardening");
	assert.equal(citationKey(hardening, taken), "abdukhamidov2024hardeninga");
	const bib = papersToBibtex([
		{ ...hardening, id: "x", venue: "Proc. IEEE ICCV", doi: undefined },
	]);
	assert.match(bib, /@inproceedings\{/);
	assert.match(bib, /booktitle = \{Proc. IEEE ICCV\}/);
	assert.match(
		formatReference(hardening),
		/^Eldor Abdukhamidov et al., “Hardening/,
	);
});

test("the printable report lists traced evidence with pages and escapes HTML", () => {
	const gap = {
		id: "gap-custom-1",
		title: "Do Grad-CAM explanations stay plausible under FGSM attacks?",
		confidence: "Needs validation",
		description: "Description",
		sourceIds: [hardening.id],
		nextStep: "Next",
		evidenceIds: ["evidence-1"],
	};
	const experiment = {
		id: "experiment-1",
		gapId: gap.id,
		title: "FGSM 8/255",
		hypothesis: "h",
		baseline: "b",
		metric: "m",
		status: "complete",
		createdAt: "2026-12-01T00:00:00.000Z",
		results: [
			{
				id: "result-1",
				sampleId: "CIFAR-10 test #3177",
				trueLabel: "airplane",
				attack: "FGSM",
				epsilon: 8 / 255,
				original: { predictedLabel: "airplane", confidence: 0.729 },
				perturbed: { predictedLabel: "bird", confidence: 0.965 },
				similarity: { metric: "SSIM", value: 0.858 },
				notes: "",
				recordedAt: "2026-12-01T00:00:00.000Z",
			},
		],
	};
	const chains = buildTraceChains([hardening], [gap], [experiment]);
	const html = buildTraceReportHtml(chains, {
		generatedAt: new Date("2026-12-04T00:00:00Z"),
	});
	assert.match(html, /^<!DOCTYPE html>/);
	assert.match(html, /1 fully traced/);
	assert.match(html, /&lt;adversarial&gt;/);
	assert.match(html, /p\. 3963, Abstract · source-checked/);
	assert.match(html, /FGSM, ε = 8\/255/);
	assert.match(html, /<ol class="refs"><li[^>]*>Eldor Abdukhamidov et al\./);
	assert.equal(escapeHtml(`"<a>'&`), "&quot;&lt;a&gt;&#39;&amp;");
});
