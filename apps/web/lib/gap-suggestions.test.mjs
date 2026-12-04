import assert from "node:assert/strict";
import test from "node:test";

import {
	groundSuggestions,
	isQuoteInput,
	keywords,
	openPhrase,
	quotesFromPapers,
	suggestGapsOffline,
} from "./gap-suggestions.ts";

const evidence = (id, kind, quote) => ({
	id,
	kind,
	quote,
	location: "p. 3",
	note: "",
	verified: true,
	createdAt: "2026-12-01T00:00:00.000Z",
});

const papers = [
	{
		id: "imported-a",
		title: "Paper A",
		evidence: [
			evidence(
				"evidence-a1",
				"limitation",
				"The evaluation does not test adversarial perturbations on Grad-CAM explanations.",
			),
			evidence("evidence-a2", "claim", "Our model reaches 95% accuracy."),
		],
	},
	{
		id: "imported-b",
		title: "Paper B",
		evidence: [
			evidence(
				"evidence-b1",
				"limitation",
				"Robustness of Grad-CAM explanations under adversarial perturbations remains unexplored.",
			),
		],
	},
	{
		id: "imported-c",
		title: "Paper C",
		evidence: [
			evidence(
				"evidence-c1",
				"limitation",
				"Experiments are limited to small image datasets such as CIFAR-10",
			),
		],
	},
];

test("quotes come only from saved passages, limitations first", () => {
	const quotes = quotesFromPapers(papers);
	assert.equal(quotes.length, 4);
	assert.equal(quotes.at(-1).id, "evidence-a2");
	assert.ok(quotes.every(isQuoteInput));
});

test("grounding drops suggestions that cite unknown passages", () => {
	const quotes = quotesFromPapers(papers);
	const grounded = groundSuggestions(
		[
			{
				title: "Real",
				question: "Q?",
				rationale: "R",
				nextStep: "N",
				evidenceIds: ["evidence-a1", "evidence-b1"],
			},
			{
				title: "Invented",
				question: "Q?",
				rationale: "R",
				nextStep: "N",
				evidenceIds: ["evidence-a1", "evidence-made-up"],
			},
			{ title: "No ids", question: "Q", nextStep: "N", evidenceIds: [] },
		],
		quotes,
	);
	assert.equal(grounded.length, 1);
	assert.deepEqual(grounded[0].paperIds, ["imported-a", "imported-b"]);
});

test("offline suggester groups shared limitations across papers", () => {
	const suggestions = suggestGapsOffline(quotesFromPapers(papers));
	assert.ok(suggestions.length >= 2);
	const shared = suggestions[0];
	assert.deepEqual(shared.evidenceIds.sort(), ["evidence-a1", "evidence-b1"]);
	assert.match(shared.title, /adversarial perturbations on Grad-CAM/i);
	const single = suggestions.find((item) =>
		item.evidenceIds.includes("evidence-c1"),
	);
	assert.ok(single);
	assert.match(single.title, /^Small image datasets/);
	// Every suggestion cites real passages.
	const ids = new Set(quotesFromPapers(papers).map((quote) => quote.id));
	assert.ok(
		suggestions.every((item) => item.evidenceIds.every((id) => ids.has(id))),
	);
});

test("open-problem phrases and keywords", () => {
	assert.equal(
		openPhrase("We do not evaluate robustness to distribution shift."),
		"robustness to distribution shift",
	);
	assert.equal(openPhrase("Our results are strong."), null);
	assert.ok(
		keywords("Adversarial perturbations of explanations").includes(
			"adversarial",
		),
	);
});

test("raw passage ids in the rationale become quote excerpts", () => {
	const quotes = [
		{
			id: "evidence-a",
			paperId: "p1",
			paperTitle: "P",
			kind: "limitation",
			quote: "Only multi-step attacks were evaluated in this study.",
			note: "",
			location: "p. 1",
			verified: true,
		},
	];
	const [suggestion] = groundSuggestions(
		[
			{
				title: "T",
				question: "Q",
				rationale:
					"Passage evidence-a shows a gap; evidence-based work is unknown.",
				nextStep: "N",
				evidenceIds: ["evidence-a"],
			},
		],
		quotes,
	);
	assert.equal(
		suggestion.rationale,
		"Passage “Only multi-step attacks were evaluated in…” shows a gap; evidence-based work is unknown.",
	);
});
