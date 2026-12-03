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

export async function searchScholarlyPapers(
	query: string,
	fetcher: typeof fetch = fetch,
): Promise<Paper[]> {
	const clean = query.trim();
	if (clean.length < 3 || clean.length > 300)
		throw new Error("Enter a search query between 3 and 300 characters.");
	const url = new URL("https://api.openalex.org/works");
	// Literal topic searches: OpenAlex interprets * as query syntax (including LLM-A*).
	url.searchParams.set(
		"search",
		clean
			.replace(/[*"\\]/g, " ")
			.replace(/\s+/g, " ")
			.trim(),
	);
	url.searchParams.set("per-page", "10");
	const headers: Record<string, string> = { Accept: "application/json" };
	if (process.env.OPENALEX_API_KEY)
		headers.Authorization = `Bearer ${process.env.OPENALEX_API_KEY}`;
	const response = await fetcher(url, {
		headers,
		signal: AbortSignal.timeout(12000),
		cache: "no-store",
	});
	if (!response.ok) {
		if (response.status === 429)
			throw new Error(
				"The scholarly search limit has been reached. Try again later or configure an OpenAlex API key.",
			);
		if (response.status === 401 || response.status === 403)
			throw new Error(
				"OpenAlex could not authorize this request. Check the server's API key configuration.",
			);
		throw new Error(
			"The scholarly search service is unavailable. Please try again.",
		);
	}
	const data = record(await response.json());
	if (!Array.isArray(data.results))
		throw new Error(
			"The scholarly search service returned an unexpected response.",
		);
	const retrievedAt = new Date().toISOString();
	const papers: Paper[] = [];
	for (const item of data.results) {
		const paper = normalizeOpenAlexWork(item, retrievedAt);
		if (paper && !findDuplicatePaper(paper, papers)) papers.push(paper);
	}
	return papers;
}
