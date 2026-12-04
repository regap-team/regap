import type { Paper } from "./research-models.ts";
import {
	normalizeCrossrefWork,
	normalizeDoi,
	normalizeOpenAlexWork,
	providerJson,
	uniquePapers,
} from "./scholarly-search.ts";

export type RelatedPaper = Paper & { citedByCount?: number };

export type RelatedPapers = {
	/** Where the citation graph came from. */
	provider: "OpenAlex" | "Crossref";
	/** Works this paper cites, most-cited first. */
	references: RelatedPaper[];
	/** Works that cite this paper, most-cited first. */
	citedBy: RelatedPaper[];
	/** OpenAlex's related works (shared concepts and citations). */
	similar: RelatedPaper[];
	/** How many references the paper lists in total. */
	referenceCount: number;
	citedByCount: number;
};

export type RelatedSeed = {
	openAlexId?: string;
	doi?: string;
	title?: string;
};

const SELECT =
	"id,display_name,publication_year,doi,authorships,primary_location,abstract_inverted_index,cited_by_count";
const PER_LIST = 12;

function workId(value: unknown): string | null {
	const match =
		typeof value === "string"
			? value.match(/(?:openalex\.org\/)?(W\d+)$/)
			: null;
	return match?.[1] ?? null;
}

function withCounts(values: unknown[]): RelatedPaper[] {
	const counts = new Map<string, number>();
	for (const value of values) {
		const item = value as Record<string, unknown>;
		const id = workId(item?.id);
		if (id && typeof item.cited_by_count === "number")
			counts.set(id, item.cited_by_count);
	}
	return uniquePapers(values, normalizeOpenAlexWork)
		.map((paper): RelatedPaper => {
			const id = workId(paper.provenance?.sourceId);
			const citedByCount = id ? counts.get(id) : undefined;
			return citedByCount === undefined ? paper : { ...paper, citedByCount };
		})
		.sort((a, b) => (b.citedByCount ?? 0) - (a.citedByCount ?? 0));
}

/** Work out which paper the user means, from its OpenAlex ID, DOI or title. */
export function seedFromPaper(paper: Paper): RelatedSeed {
	const openAlexId =
		paper.provenance?.provider === "OpenAlex"
			? (workId(paper.provenance.sourceId) ?? undefined)
			: undefined;
	const doi = normalizeDoi(paper.doi);
	return {
		...(openAlexId ? { openAlexId } : {}),
		...(doi ? { doi } : {}),
		title: paper.title,
	};
}

async function openAlexGraph(
	seed: RelatedSeed,
	fetcher: typeof fetch,
	timeoutMs: number,
): Promise<RelatedPapers> {
	const fields = `id,display_name,referenced_works,related_works,cited_by_count`;
	let work: Record<string, unknown> | null = null;
	if (seed.openAlexId || seed.doi) {
		const url = new URL(
			`https://api.openalex.org/works/${
				seed.openAlexId ?? `doi:${encodeURIComponent(seed.doi ?? "")}`
			}`,
		);
		url.searchParams.set("select", fields);
		work = await providerJson(url, "OpenAlex", fetcher, timeoutMs);
	} else if (seed.title) {
		const url = new URL("https://api.openalex.org/works");
		url.searchParams.set("search", seed.title.replace(/[*"\\]/g, " "));
		url.searchParams.set("per-page", "1");
		url.searchParams.set("select", fields);
		const data = await providerJson(url, "OpenAlex", fetcher, timeoutMs);
		const first = Array.isArray(data.results) ? data.results[0] : null;
		const title = (value: unknown) =>
			String(value ?? "")
				.toLowerCase()
				.replace(/[^\p{L}\p{N}]/gu, "");
		if (
			first &&
			typeof first === "object" &&
			title((first as Record<string, unknown>).display_name) ===
				title(seed.title)
		)
			work = first as Record<string, unknown>;
	}
	const id = workId(work?.id);
	if (!work || !id)
		throw new Error(
			"OpenAlex has no record of this paper. Add its DOI to find related work.",
		);

	const references = (
		Array.isArray(work.referenced_works) ? work.referenced_works : []
	)
		.map(workId)
		.filter((value): value is string => Boolean(value));
	const related = (Array.isArray(work.related_works) ? work.related_works : [])
		.map(workId)
		.filter((value): value is string => Boolean(value));

	async function byIds(ids: string[]): Promise<RelatedPaper[]> {
		if (!ids.length) return [];
		const url = new URL("https://api.openalex.org/works");
		url.searchParams.set("filter", `openalex:${ids.slice(0, 50).join("|")}`);
		url.searchParams.set("per-page", "50");
		url.searchParams.set("select", SELECT);
		const data = await providerJson(url, "OpenAlex", fetcher, timeoutMs);
		return withCounts(Array.isArray(data.results) ? data.results : []).slice(
			0,
			PER_LIST,
		);
	}
	async function citing(): Promise<RelatedPaper[]> {
		const url = new URL("https://api.openalex.org/works");
		url.searchParams.set("filter", `cites:${id}`);
		url.searchParams.set("sort", "cited_by_count:desc");
		url.searchParams.set("per-page", String(PER_LIST));
		url.searchParams.set("select", SELECT);
		const data = await providerJson(url, "OpenAlex", fetcher, timeoutMs);
		return withCounts(Array.isArray(data.results) ? data.results : []);
	}

	const [referencePapers, citedBy, similar] = await Promise.all([
		byIds(references),
		citing(),
		byIds(related),
	]);
	return {
		provider: "OpenAlex",
		references: referencePapers,
		citedBy,
		similar,
		referenceCount: references.length,
		citedByCount:
			typeof work.cited_by_count === "number" ? work.cited_by_count : 0,
	};
}

/** Crossref lists a paper's references when the publisher deposited them. */
async function crossrefReferences(
	doi: string,
	fetcher: typeof fetch,
	timeoutMs: number,
): Promise<RelatedPapers> {
	const work = await providerJson(
		new URL(`https://api.crossref.org/works/${encodeURIComponent(doi)}`),
		"Crossref",
		fetcher,
		timeoutMs,
	);
	const message = (work.message ?? {}) as Record<string, unknown>;
	const dois = (Array.isArray(message.reference) ? message.reference : [])
		.map((item) =>
			normalizeDoi(String((item as Record<string, unknown>)?.DOI ?? "")),
		)
		.filter((value) => /^10\.\d{4,9}\/\S+$/.test(value));
	let references: RelatedPaper[] = [];
	if (dois.length) {
		const url = new URL("https://api.crossref.org/works");
		url.searchParams.set(
			"filter",
			dois
				.slice(0, 40)
				.map((value) => `doi:${value}`)
				.join(","),
		);
		url.searchParams.set("rows", "40");
		url.searchParams.set(
			"select",
			"DOI,title,author,published,container-title,abstract,URL,is-referenced-by-count",
		);
		const data = await providerJson(url, "Crossref", fetcher, timeoutMs);
		const items = Array.isArray(
			(data.message as Record<string, unknown>)?.items,
		)
			? ((data.message as Record<string, unknown>).items as unknown[])
			: [];
		const counts = new Map(
			items.map((item) => {
				const record = item as Record<string, unknown>;
				return [
					normalizeDoi(String(record.DOI ?? "")),
					Number(record["is-referenced-by-count"] ?? 0),
				];
			}),
		);
		references = uniquePapers(items, normalizeCrossrefWork)
			.map((paper) => ({
				...paper,
				citedByCount: counts.get(normalizeDoi(paper.doi)) ?? 0,
			}))
			.sort((a, b) => (b.citedByCount ?? 0) - (a.citedByCount ?? 0))
			.slice(0, PER_LIST);
	}
	return {
		provider: "Crossref",
		references,
		citedBy: [],
		similar: [],
		referenceCount: dois.length,
		citedByCount: Number(message["is-referenced-by-count"] ?? 0),
	};
}

/**
 * Follow a paper's citations: what it cites, what cites it and what OpenAlex
 * considers related. Falls back to Crossref's reference list when OpenAlex is
 * unavailable and the paper has a DOI.
 */
export async function findRelatedPapers(
	seed: RelatedSeed,
	fetcher: typeof fetch = fetch,
	timeoutMs = 8000,
): Promise<RelatedPapers> {
	try {
		return await openAlexGraph(seed, fetcher, timeoutMs);
	} catch (primary) {
		if (!seed.doi) throw primary;
		try {
			return await crossrefReferences(seed.doi, fetcher, timeoutMs);
		} catch {
			throw primary;
		}
	}
}
