import type { Evidence, Paper } from "./research-models.ts";

/** One saved passage, as sent to the suggester. */
export type QuoteInput = {
	id: string;
	paperId: string;
	paperTitle: string;
	kind: Evidence["kind"];
	quote: string;
	note: string;
	location: string;
	verified: boolean;
};

export type GapSuggestion = {
	title: string;
	question: string;
	rationale: string;
	nextStep: string;
	/** Saved passages this suggestion rests on. Always IDs from the input. */
	evidenceIds: string[];
	/** Papers those passages come from. */
	paperIds: string[];
};

export type SuggestionSource = "ai" | "keywords";

export const MAX_QUOTES = 80;
export const MAX_QUOTE_LENGTH = 1200;
export const MAX_SUGGESTIONS = 6;

/** Collect the passages saved on the user's own papers. */
export function quotesFromPapers(papers: Paper[]): QuoteInput[] {
	return papers
		.flatMap((paper) =>
			(paper.evidence ?? []).map((evidence) => ({
				id: evidence.id,
				paperId: paper.id,
				paperTitle: paper.title.slice(0, 300),
				kind: evidence.kind,
				quote: evidence.quote.slice(0, MAX_QUOTE_LENGTH),
				note: evidence.note.slice(0, 500),
				location: evidence.location.slice(0, 200),
				verified: evidence.verified,
			})),
		)
		.sort(
			(a, b) =>
				Number(b.kind === "limitation") - Number(a.kind === "limitation") ||
				Number(b.verified) - Number(a.verified),
		)
		.slice(0, MAX_QUOTES);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isQuoteInput(value: unknown): value is QuoteInput {
	return (
		isRecord(value) &&
		typeof value.id === "string" &&
		value.id.startsWith("evidence-") &&
		value.id.length <= 150 &&
		typeof value.paperId === "string" &&
		value.paperId.length <= 150 &&
		typeof value.paperTitle === "string" &&
		value.paperTitle.length <= 300 &&
		["claim", "limitation", "method", "result"].includes(String(value.kind)) &&
		typeof value.quote === "string" &&
		value.quote.trim().length > 0 &&
		value.quote.length <= MAX_QUOTE_LENGTH &&
		typeof value.note === "string" &&
		value.note.length <= 500 &&
		typeof value.location === "string" &&
		value.location.length <= 200 &&
		typeof value.verified === "boolean"
	);
}

function clean(value: unknown, max: number) {
	return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/**
 * Keep only suggestions that cite passages the user actually saved, and fill
 * in which papers they come from. Anything citing an unknown ID is dropped,
 * so a suggestion can never point at a quote that does not exist.
 */
/** Replace raw passage ids in model text with a short excerpt of the quote. */
function withoutIds(text: string, byId: Map<string, QuoteInput>) {
	return text.replace(/evidence-[A-Za-z0-9_-]+/g, (id) => {
		const quote = byId.get(id)?.quote.trim();
		// Leave ordinary words such as "evidence-based" alone.
		if (!quote) return id;
		const words = quote.split(/\s+/);
		return `“${words.slice(0, 6).join(" ")}${words.length > 6 ? "…" : ""}”`;
	});
}

export function groundSuggestions(
	raw: unknown[],
	quotes: QuoteInput[],
): GapSuggestion[] {
	const byId = new Map(quotes.map((quote) => [quote.id, quote]));
	const out: GapSuggestion[] = [];
	for (const item of raw) {
		if (!isRecord(item) || !Array.isArray(item.evidenceIds)) continue;
		const ids = [
			...new Set(
				item.evidenceIds.filter(
					(id): id is string => typeof id === "string" && byId.has(id),
				),
			),
		];
		if (ids.length === 0 || ids.length !== item.evidenceIds.length) continue;
		const title = clean(item.title, 200);
		const question = clean(item.question, 1500);
		const nextStep = clean(item.nextStep, 1000);
		if (!title || !question || !nextStep) continue;
		out.push({
			title,
			question,
			rationale: withoutIds(clean(item.rationale, 1000), byId),
			nextStep,
			evidenceIds: ids,
			paperIds: [
				...new Set(ids.map((id) => byId.get(id)?.paperId ?? "")),
			].filter(Boolean),
		});
		if (out.length >= MAX_SUGGESTIONS) break;
	}
	return out;
}

// ---- Offline suggester: keyword overlap between limitation passages ----

const STOPWORDS = new Set(
	`about above after again against all also although among an and any are as at be because been before being below between both but by can could did do does doing during each either few for from further had has have having here how however if in into is it its itself just less more most much must neither no nor not of off on once only or other our out over own per same should since so some such than that the their them then there these they this those through thus to too under until up upon very via was we were what when where whether which while who whom why will with within without would yet you your paper work study studies approach method methods results result show shows shown propose proposed using used use based also may might model models however data dataset datasets evaluation evaluate evaluated limited limitation limitations future further`.split(
		/\s+/,
	),
);

function stem(word: string) {
	return word
		.replace(/(ies)$/, "y")
		.replace(/(ing|ed|es|s)$/, "")
		.slice(0, 14);
}

export function keywords(text: string): string[] {
	return [
		...new Set(
			text
				.toLowerCase()
				.normalize("NFKD")
				.replace(/[^\p{L}\p{N}\s-]/gu, " ")
				.split(/[\s-]+/)
				.filter((word) => word.length >= 4 && !STOPWORDS.has(word))
				.map(stem)
				.filter((word) => word.length >= 3),
		),
	];
}

const OPEN_CUE =
	/\b(?:does not|do not|did not|doesn't|don't|is not|are not|was not|were not|cannot|can't|fails? to|left for future work|leave[s]? .* (?:to|for) future work|future work|remains? (?:unclear|open|unexplored|untested)|not (?:yet )?(?:tested|evaluated|explored|studied|considered|addressed|examined|measured)|only (?:on|for|with|in)|limited to|restricted to|outside (?:the )?scope)\b/i;

const ASSUMPTION_CUE =
	/\b(?:expected to|assum\w*|hypothes\w*|presum\w*|likely|should|vulnerable|susceptible|it is (?:both )?possible|generali[sz]e)\b/i;

/** The phrase after an "open problem" cue, e.g. "does not test X" → "X". */
export function openPhrase(text: string): string | null {
	const match =
		text.match(
			/\b(?:does not|do not|did not|doesn't|don't|fails? to|cannot|can't)\s+(?:\w+\s+){0,2}?(?:test|evaluate|consider|address|examine|measure|cover|explore|study|handle|account for|include)\s+([^.;:]{6,120})/i,
		) ??
		text.match(
			/\b(?:not (?:yet )?(?:tested|evaluated|explored|studied|considered|addressed|examined|measured) (?:on|for|with|in|under|against)?)\s*([^.;:]{6,120})/i,
		) ??
		text.match(
			/\b(?:only (?:on|for|with|in)|limited to|restricted to)\s+([^.;:]{4,120})/i,
		);
	const phrase = match?.[1]?.trim().replace(/\s+/g, " ");
	return phrase ? phrase.replace(/[,\s]+$/, "") : null;
}

function capitalize(text: string) {
	return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Suggest gaps without any AI service: limitation passages that point at the
 * same open issue across papers are grouped by shared keywords, and single
 * passages that state an explicit open problem become their own suggestion.
 */
export function suggestGapsOffline(quotes: QuoteInput[]): GapSuggestion[] {
	const candidates = quotes.filter(
		(quote) =>
			quote.kind === "limitation" ||
			OPEN_CUE.test(`${quote.quote} ${quote.note}`),
	);
	const terms = new Map(
		candidates.map((quote) => [
			quote.id,
			keywords(`${quote.quote} ${quote.note}`),
		]),
	);
	const suggestions: GapSuggestion[] = [];
	const used = new Set<string>();

	// 1. Shared issues: passages from different papers with ≥2 common keywords.
	for (const seed of candidates) {
		if (used.has(seed.id)) continue;
		const seedTerms = terms.get(seed.id) ?? [];
		const group = [seed];
		let shared = new Set(seedTerms);
		for (const other of candidates) {
			if (other.id === seed.id || used.has(other.id)) continue;
			if (group.some((quote) => quote.paperId === other.paperId)) continue;
			const overlap = (terms.get(other.id) ?? []).filter((word) =>
				shared.has(word),
			);
			if (overlap.length >= 2) {
				group.push(other);
				shared = new Set(overlap);
			}
		}
		if (group.length < 2) continue;
		for (const quote of group) used.add(quote.id);
		const topic = [...shared].slice(0, 3).join(", ");
		const phrase = group.map((quote) => openPhrase(quote.quote)).find(Boolean);
		suggestions.push({
			title: phrase
				? capitalize(`${phrase}`.slice(0, 120))
				: `Open issue shared by ${group.length} papers: ${topic}`,
			question: `${group.length} papers name a related limitation (${topic}). Is this still open, and what would a study that addresses it across these settings show?`,
			rationale: `Matched by shared terms (${topic}) in the saved passages. Read the passages to confirm they describe the same problem.`,
			nextStep: `Search for recent work on ${topic} to check whether it has been addressed, and look for counterexamples.`,
			evidenceIds: group.map((quote) => quote.id),
			paperIds: [...new Set(group.map((quote) => quote.paperId))],
		});
	}

	// 2. Single explicit open problems.
	for (const quote of candidates) {
		if (used.has(quote.id) || suggestions.length >= MAX_SUGGESTIONS) continue;
		const phrase = openPhrase(`${quote.quote} ${quote.note}`);
		if (!phrase) continue;
		used.add(quote.id);
		suggestions.push({
			title: capitalize(`${phrase}`.slice(0, 120)),
			question: `“${quote.paperTitle}” leaves this open: ${phrase}. What happens when it is tested directly?`,
			rationale:
				"The passage states an explicit open problem. One paper is thin evidence for a gap: look for related work first.",
			nextStep: `Search for papers that test ${phrase.slice(0, 80)}, then record what they found.`,
			evidenceIds: [quote.id],
			paperIds: [quote.paperId],
		});
	}

	// 3. Claims stated as expectations or assumptions are testable on their own.
	for (const quote of quotes) {
		if (used.has(quote.id) || suggestions.length >= MAX_SUGGESTIONS) continue;
		if (quote.kind !== "claim" && quote.kind !== "result") continue;
		if (!ASSUMPTION_CUE.test(quote.quote)) continue;
		used.add(quote.id);
		const words = quote.quote.replace(/\s+/g, " ").split(" ");
		const short = `${words.slice(0, 12).join(" ")}${words.length > 12 ? "…" : ""}`;
		suggestions.push({
			title: `Test the assumption: ${short}`.slice(0, 200),
			question: `“${quote.paperTitle}” states: “${quote.quote.slice(0, 600)}” Does this hold in a setting the paper did not evaluate?`,
			rationale:
				"The passage is phrased as an expectation or general claim, so it can be tested directly. Check how the paper itself supports it.",
			nextStep:
				"Pick one setting outside the paper's evaluation and plan an experiment that could contradict the claim.",
			evidenceIds: [quote.id],
			paperIds: [quote.paperId],
		});
	}

	return suggestions.slice(0, MAX_SUGGESTIONS);
}
