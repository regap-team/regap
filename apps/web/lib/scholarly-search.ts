import type { Paper } from "./research-models.ts";

function record(value: unknown): Record<string, unknown> {
	return value && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

function text(value: unknown, limit: number): string {
	return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

export function normalizeDoi(value: string | undefined): string {
	return (value ?? "")
		.trim()
		.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")
		.toLowerCase();
}

function normalizedUrl(value: string | undefined): string {
	try {
		const url = new URL(value ?? "");
		const path = url.pathname
			.replace(/^\/pdf\//, "/abs/")
			.replace(/\.pdf$/, "");
		return `${url.hostname.toLowerCase()}${path.replace(/\/$/, "")}`;
	} catch {
		return "";
	}
}

export function findDuplicatePaper(
	candidate: Paper,
	papers: Paper[],
): Paper | undefined {
	const title = (value: string) =>
		value
			.normalize("NFKD")
			.toLowerCase()
			.replace(/[^\p{L}\p{N}]/gu, "");
	return papers.find(
		(paper) =>
			paper.id === candidate.id ||
			(Boolean(normalizeDoi(candidate.doi)) &&
				normalizeDoi(candidate.doi) === normalizeDoi(paper.doi)) ||
			(Boolean(normalizedUrl(candidate.url)) &&
				normalizedUrl(candidate.url) === normalizedUrl(paper.url)) ||
			(candidate.year === paper.year &&
				title(candidate.title) === title(paper.title)),
	);
}

/** Reconstruct OpenAlex's positional abstract without inferring missing content. */
export function reconstructAbstract(value: unknown): string {
	const words = new Map<number, string>();
	for (const [word, positions] of Object.entries(record(value))) {
		if (!Array.isArray(positions)) continue;
		for (const position of positions) {
			if (Number.isInteger(position) && position >= 0 && position < 5000)
				words.set(position, word);
		}
	}
	return [...words.entries()]
		.sort(([a], [b]) => a - b)
		.map(([, word]) => word)
		.join(" ")
		.slice(0, 10000);
}

export function normalizeOpenAlexWork(
	value: unknown,
	retrievedAt: string,
): Paper | null {
	const work = record(value);
	const id = text(work.id, 150);
	const title = text(work.display_name ?? work.title, 300);
	const year = work.publication_year;
	if (
		!/^https:\/\/openalex\.org\/W\d+$/.test(id) ||
		!title ||
		typeof year !== "number" ||
		!Number.isInteger(year) ||
		year < 1900 ||
		year > 2100
	)
		return null;
	const authors = (Array.isArray(work.authorships) ? work.authorships : [])
		.map((item) => text(record(record(item).author).display_name, 150))
		.filter(Boolean)
		.join(", ")
		.slice(0, 500);
	const location = record(work.primary_location);
	const source = record(location.source);
	const doi = normalizeDoi(text(work.doi, 300));
	const landingUrl = text(location.landing_page_url, 1200);
	return {
		id: `imported-openalex-${id.split("/").pop()}`,
		title,
		authors: authors || "Authors not supplied",
		year,
		venue: text(source.display_name, 300) || "Venue not supplied",
		summary:
			reconstructAbstract(work.abstract_inverted_index) ||
			"Abstract not supplied by OpenAlex. Read the original source.",
		limitation:
			"Not yet assessed. Read the source before identifying a limitation.",
		doi: /^10\.\d{4,9}\/\S+$/i.test(doi) ? doi : undefined,
		url: /^https?:\/\//i.test(landingUrl) ? landingUrl : id,
		provenance: { provider: "OpenAlex", sourceId: id, retrievedAt },
	};
}

function plainMetadataText(value: unknown, limit: number): string {
	const entities: Record<string, string> = {
		amp: "&",
		lt: "<",
		gt: ">",
		quot: '"',
		apos: "'",
		nbsp: " ",
	};
	return text(value, limit * 3)
		.replace(/<[^>]*>/g, " ")
		.replace(
			/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,
			(match, entity: string) => {
				if (!entity.startsWith("#"))
					return entities[entity.toLowerCase()] ?? match;
				const point = entity.toLowerCase().startsWith("#x")
					? Number.parseInt(entity.slice(2), 16)
					: Number.parseInt(entity.slice(1), 10);
				return point >= 0 && point <= 0x10ffff
					? String.fromCodePoint(point)
					: match;
			},
		)
		.replace(/<[^>]*>/g, " ")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, limit);
}

function firstMetadataText(value: unknown, limit: number): string {
	return plainMetadataText(
		Array.isArray(value)
			? value.find((item) => typeof item === "string" && item.trim())
			: value,
		limit,
	);
}

function publicationYear(work: Record<string, unknown>): number | undefined {
	for (const value of [
		work.published,
		work["published-print"],
		work["published-online"],
		work.issued,
	]) {
		const dates = record(value)["date-parts"];
		const year =
			Array.isArray(dates) && Array.isArray(dates[0]) ? dates[0][0] : undefined;
		if (
			typeof year === "number" &&
			Number.isInteger(year) &&
			year >= 1900 &&
			year <= 2100
		)
			return year;
	}
	return undefined;
}

/** Publisher-deposited Crossref metadata; missing fields are never inferred. */
export function normalizeCrossrefWork(
	value: unknown,
	retrievedAt: string,
): Paper | null {
	const work = record(value);
	const doi = normalizeDoi(text(work.DOI, 300));
	const title = firstMetadataText(work.title, 300);
	const year = publicationYear(work);
	if (!/^10\.\d{4,9}\/\S+$/i.test(doi) || !title || year === undefined)
		return null;
	const authors = (Array.isArray(work.author) ? work.author : [])
		.map((item) => {
			const author = record(item);
			return (
				plainMetadataText(
					[author.given, author.family]
						.filter((part) => typeof part === "string")
						.join(" "),
					150,
				) || plainMetadataText(author.name, 150)
			);
		})
		.filter(Boolean)
		.join(", ")
		.slice(0, 500);
	const sourceId = `https://doi.org/${doi.split("/").map(encodeURIComponent).join("/")}`;
	// Bound IDs for long DOIs. Deduplication also compares the complete DOI.
	let hash = 2166136261;
	for (const character of doi)
		hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
	return {
		id: `imported-crossref-${encodeURIComponent(doi).slice(0, 100)}-${(hash >>> 0).toString(16)}`,
		title,
		authors: authors || "Authors not supplied",
		year,
		venue:
			firstMetadataText(work["container-title"], 300) || "Venue not supplied",
		summary:
			plainMetadataText(work.abstract, 10000) ||
			"Abstract not supplied by Crossref. Read the original source.",
		limitation:
			"Not yet assessed. Read the source before identifying a limitation.",
		doi,
		url: sourceId,
		provenance: { provider: "Crossref", sourceId, retrievedAt },
	};
}

export async function providerJson(
	url: URL,
	provider: string,
	fetcher: typeof fetch,
	timeoutMs: number,
): Promise<Record<string, unknown>> {
	const headers: Record<string, string> = { Accept: "application/json" };
	if (provider === "OpenAlex" && process.env.OPENALEX_API_KEY?.trim())
		headers.Authorization = `Bearer ${process.env.OPENALEX_API_KEY.trim()}`;
	if (provider === "Crossref")
		headers["User-Agent"] = "ReGap/0.1 (scholarly metadata search)";
	const response = await fetcher(url, {
		headers,
		signal: AbortSignal.timeout(timeoutMs),
		cache: "no-store",
	});
	if (!response.ok) {
		if (response.status === 429)
			throw new Error(`${provider}'s search rate limit was reached.`);
		if (response.status === 401 || response.status === 403)
			throw new Error(`${provider} could not authorize this request.`);
		throw new Error(`${provider} is temporarily unavailable.`);
	}
	try {
		return record(await response.json());
	} catch (failure) {
		if (
			failure instanceof Error &&
			(failure.name === "TimeoutError" || failure.name === "AbortError")
		)
			throw failure;
		throw new Error(`${provider} returned an unexpected response.`);
	}
}

export function uniquePapers(
	values: unknown[],
	normalize: (value: unknown, date: string) => Paper | null,
): Paper[] {
	const retrievedAt = new Date().toISOString();
	const papers: Paper[] = [];
	for (const item of values) {
		const paper = normalize(item, retrievedAt);
		if (paper && !findDuplicatePaper(paper, papers)) papers.push(paper);
	}
	return papers;
}

function comparableTitle(value: string): string {
	return value
		.normalize("NFKD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();
}

function titleMatch(title: string, query: string): number {
	const paper = comparableTitle(title);
	if (!paper || !query) return 0;
	if (paper === query) return 3;
	const words = query.split(" ").length;
	// A pasted title without its subtitle, or with extra words around it.
	if (
		words >= 3 &&
		(paper.startsWith(`${query} `) || query.startsWith(`${paper} `))
	)
		return 2;
	if (words >= 4 && ` ${paper} `.includes(` ${query} `)) return 1;
	return 0;
}

/**
 * Put papers whose title matches the query first, keeping the provider's order
 * otherwise. Crossref's relevance ranking can bury an exact title below
 * papers that merely share its words.
 */
export function rankByTitleMatch(papers: Paper[], query: string): Paper[] {
	const target = comparableTitle(query);
	return papers
		.map((paper, index) => ({
			paper,
			index,
			score: titleMatch(paper.title, target),
		}))
		.sort((a, b) => b.score - a.score || a.index - b.index)
		.map((item) => item.paper);
}

export async function searchScholarlyPapers(
	query: string,
	fetcher: typeof fetch = fetch,
	providerTimeoutMs = 6500,
): Promise<Paper[]> {
	const clean = query
		.trim()
		.replace(/[*"\\]/g, " ")
		.replace(/\s+/g, " ")
		.trim();
	if (clean.length < 3 || clean.length > 300)
		throw new Error("Enter a search query between 3 and 300 characters.");
	const timeoutMs = Math.min(6500, Math.max(1, providerTimeoutMs));
	const url = new URL("https://api.openalex.org/works");
	// Literal topic searches: OpenAlex interprets * as query syntax (including LLM-A*).
	url.searchParams.set("search", clean);
	url.searchParams.set("per-page", "10");
	url.searchParams.set(
		"select",
		"id,display_name,publication_year,doi,authorships,primary_location,abstract_inverted_index",
	);
	let primaryFailure: unknown;
	try {
		const data = await providerJson(url, "OpenAlex", fetcher, timeoutMs);
		if (!Array.isArray(data.results))
			throw new Error("OpenAlex returned an unexpected response.");
		return rankByTitleMatch(
			uniquePapers(data.results, normalizeOpenAlexWork),
			clean,
		);
	} catch (failure) {
		primaryFailure = failure;
	}

	// Crossref is an independent public metadata service. It provides real
	// publisher records when shared egress limits or a provider outage block OpenAlex.
	const fallbackUrl = new URL("https://api.crossref.org/works");
	fallbackUrl.searchParams.set("query.bibliographic", clean);
	fallbackUrl.searchParams.set("rows", "10");
	fallbackUrl.searchParams.set(
		"select",
		"DOI,title,author,published,container-title,abstract,URL",
	);
	try {
		const data = await providerJson(
			fallbackUrl,
			"Crossref",
			fetcher,
			timeoutMs,
		);
		const message = record(data.message);
		if (!Array.isArray(message.items))
			throw new Error("Crossref returned an unexpected response.");
		return rankByTitleMatch(
			uniquePapers(message.items, normalizeCrossrefWork),
			clean,
		);
	} catch (failure) {
		const reason = (value: unknown) =>
			value instanceof Error &&
			["AbortError", "TimeoutError"].includes(value.name)
				? "request timed out"
				: value instanceof Error
					? value.message
					: "network request failed";
		throw new Error(
			`Scholarly search is temporarily unavailable. OpenAlex: ${reason(primaryFailure)} Crossref: ${reason(failure)} Please try again shortly.`,
		);
	}
}
