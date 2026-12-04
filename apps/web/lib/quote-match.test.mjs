import assert from "node:assert/strict";
import test from "node:test";

import {
	dehyphenate,
	findQuote,
	looseQuote,
	normalizeQuote,
	pageLocation,
} from "./quote-match.ts";

const pages = [
	{
		page: 1,
		text: "Abstract—Similar to prediction models, interpre-\ntation models are also susceptible to adversarial inputs.\nThis work ﬁnds that",
	},
	{
		page: 2,
		text: "“It is both possible and practical” to create an adversarial input to fool the target DNN\nmodel and its coupled interpretation model simultaneously. The interpretation of",
	},
	{ page: 3, text: "adversarial inputs is expected to differ remarkably." },
];

test("quotes are found across hyphenated line breaks, ligatures and curly quotes", () => {
	assert.deepEqual(
		findQuote(
			pages,
			"Similar to prediction models, interpretation models are also susceptible to adversarial inputs.",
		),
		{ page: 1, kind: "exact" },
	);
	assert.deepEqual(findQuote(pages, "This work finds that"), {
		page: 1,
		kind: "exact",
	});
	assert.deepEqual(
		findQuote(
			pages,
			'"It is both possible and practical" to create an adversarial input to fool the target DNN model',
		),
		{ page: 2, kind: "exact" },
	);
});

test("quotes running over a page break report their first page; wording changes are not found", () => {
	assert.deepEqual(
		findQuote(
			pages,
			"The interpretation of adversarial inputs is expected to differ remarkably",
		),
		{ page: 2, kind: "exact" },
	);
	assert.deepEqual(
		findQuote(
			pages,
			"similar to prediction models interpretation models are also",
		),
		{ page: 1, kind: "loose" },
	);
	assert.equal(
		findQuote(pages, "interpretation models are never susceptible"),
		null,
	);
	assert.equal(findQuote(pages, ""), null);
});

test("helpers normalise text and label pages", () => {
	assert.equal(
		dehyphenate("inter-\n pretation  model"),
		"interpretation model",
	);
	assert.equal(normalizeQuote("“Fine”—ﬁne"), '"fine"-fine');
	assert.equal(looseQuote("A, b; C!"), "a b c");
	assert.equal(pageLocation(2, { firstPrintedPage: 3963 }), "p. 3964");
	assert.equal(pageLocation(1, { labels: ["iv", "v"] }), "p. iv");
	assert.equal(pageLocation(5, {}), "p. 5");
});
