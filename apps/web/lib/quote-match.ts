/**
 * Matching a typed or pasted quote against text extracted from a PDF.
 *
 * PDF text differs from what people paste in predictable ways: ligatures
 * (ﬁ → fi), curly quotes, en/em dashes, words hyphenated across line breaks,
 * and arbitrary line breaks and spacing. Both sides are normalised the same
 * way before comparing.
 */

/** Text of one PDF page, items joined in reading order, with "\n" at line ends. */
export type PageText = { page: number; text: string };

export type QuoteMatch = {
	/** 1-based PDF page where the quote starts. */
	page: number;
	/** "exact": same words and punctuation; "loose": same words, punctuation ignored. */
	kind: "exact" | "loose";
};

/** Join "interpre-\ntation" back into one word, then flatten whitespace. */
export function dehyphenate(text: string) {
	return text
		.replace(/­/g, "")
		.replace(/([A-Za-zÀ-ɏ])-\s*\n\s*([a-zß-ɏ])/g, "$1$2")
		.replace(/\s+/g, " ")
		.trim();
}

export function normalizeQuote(text: string) {
	return dehyphenate(text.normalize("NFKC"))
		.replace(/[‘’‚‛′]/g, "'")
		.replace(/[“”„‟″]/g, '"')
		.replace(/[‐-―−]/g, "-")
		.replace(/…/g, "...")
		.toLowerCase();
}

/** Words only: drops punctuation and spacing differences entirely. */
export function looseQuote(text: string) {
	return normalizeQuote(text)
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();
}

/** Strip surrounding quotation marks a user may have pasted with the passage. */
function stripOuterQuotes(text: string) {
	return text.trim().replace(/^["'“”‘’«»]+|["'“”‘’«»]+$/g, "");
}

/**
 * Find where a quote appears. Pages are searched as one continuous text so a
 * quote that runs over a page break is still found (reported at its first page).
 */
export function findQuote(pages: PageText[], quote: string): QuoteMatch | null {
	const target = stripOuterQuotes(quote);
	if (!target) return null;
	for (const [kind, normalise] of [
		["exact", normalizeQuote],
		["loose", looseQuote],
	] as const) {
		const needle = normalise(target);
		if (needle.length < 4) continue;
		let combined = "";
		const starts: Array<{ page: number; at: number }> = [];
		for (const page of pages) {
			starts.push({ page: page.page, at: combined.length });
			combined += `${normalise(page.text)} `;
		}
		const at = combined.indexOf(needle);
		if (at < 0) continue;
		let page = starts[0]?.page ?? 1;
		for (const start of starts) if (start.at <= at) page = start.page;
		return { page, kind };
	}
	return null;
}

/** "p. 3963" from a PDF page number, honouring printed page labels or an offset. */
export function pageLocation(
	pdfPage: number,
	options: { labels?: (string | null)[] | null; firstPrintedPage?: number },
) {
	const label = options.labels?.[pdfPage - 1];
	if (label?.trim()) return `p. ${label.trim()}`;
	const first = options.firstPrintedPage ?? 1;
	return `p. ${pdfPage + first - 1}`;
}
