import { texAscii } from "./latex.ts";
import type { Paper } from "./research-models";

const LATEX_SPECIALS: Record<string, string> = {
	"\\": "\\textbackslash{}",
	"{": "\\{",
	"}": "\\}",
	"&": "\\&",
	"%": "\\%",
	$: "\\$",
	"#": "\\#",
	_: "\\_",
	"~": "\\textasciitilde{}",
	"^": "\\textasciicircum{}",
};

/** Escape characters that would break a BibTeX field. Unicode is kept (biber/BibLaTeX read UTF-8). */
export function escapeBibtex(value: string) {
	return value.replace(
		/[\\{}&%$#_~^]/g,
		(char) => LATEX_SPECIALS[char] ?? char,
	);
}

function asciiWord(value: string) {
	return value
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.replace(/[^A-Za-z0-9]/g, "");
}

const STOP_WORDS = new Set([
	"a",
	"an",
	"the",
	"on",
	"of",
	"for",
	"and",
	"in",
	"to",
]);

/** e.g. "abdukhamidov2024hardening" — stable, readable, and unique within one export. */
export function citationKey(paper: Paper, taken: Set<string> = new Set()) {
	const firstAuthor = paper.authors.split(/,| and /)[0]?.trim() ?? "";
	const surname = asciiWord(
		firstAuthor.split(/\s+/).at(-1) ?? "",
	).toLowerCase();
	const word =
		paper.title
			.split(/\s+/)
			.map((part) => asciiWord(part).toLowerCase())
			.find((part) => part && !STOP_WORDS.has(part)) ?? "";
	const base = `${surname || "anon"}${paper.year || ""}${word}`;
	let key = base;
	for (let n = 0; taken.has(key); n += 1)
		key = `${base}${String.fromCharCode(97 + (n % 26))}${n >= 26 ? n : ""}`;
	taken.add(key);
	return key;
}

/** "A. One, B. Two" → "A. One and B. Two" (BibTeX's author separator). */
export function bibtexAuthors(authors: string) {
	return authors
		.split(/\s*,\s*|\s+and\s+/)
		.map((name) => name.trim())
		.filter(Boolean)
		.join(" and ");
}

/** Split "Journal Name, 21(4), 3963–3976" into journal, volume, number and pages when present. */
export function parseVenue(venue: string, year?: number) {
	const match = venue.match(
		/^(.*?),\s*(\d+)\s*(?:\((\d+)\))?\s*(?:,\s*(?:pp\.\s*)?(\d+)\s*[–-]+\s*(\d+))?\s*$/,
	);
	if (!match?.[1] || (match[2] === String(year) && !match[4]))
		return { journal: venue.trim() };
	return {
		journal: match[1].trim(),
		volume: match[2],
		number: match[3],
		pages: match[4] && match[5] ? `${match[4]}--${match[5]}` : undefined,
	};
}

function looksLikeConference(venue: string) {
	return /\b(proc\.|proceedings|conference|symposium|workshop|icml|neurips|iclr|cvpr|iccv|eccv|aaai|ijcai|acl|emnlp|naacl|usenix)\b/i.test(
		venue,
	);
}

/**
 * One BibTeX entry. With `ascii`, accents and symbols are written as TeX
 * commands ({\"{o}}, {$\varepsilon$}) so classic BibTeX styles and pdfLaTeX
 * handle them; otherwise Unicode is kept for biber/BibLaTeX.
 */
export function paperToBibtex(
	paper: Paper,
	key: string,
	options: { ascii?: boolean } = {},
) {
	const text = (value: string) =>
		options.ascii ? texAscii(escapeBibtex(value)) : escapeBibtex(value);
	const venue = parseVenue(paper.venue, paper.year);
	const conference = looksLikeConference(paper.venue);
	const fields: Array<[string, string | undefined]> = [
		["title", `{${text(paper.title)}}`],
		["author", text(bibtexAuthors(paper.authors))],
		["year", paper.year ? String(paper.year) : undefined],
		[conference ? "booktitle" : "journal", text(venue.journal)],
		["volume", venue.volume],
		["number", venue.number],
		["pages", venue.pages],
		["doi", paper.doi ? escapeBibtex(paper.doi) : undefined],
		[
			"url",
			paper.url ?? (paper.doi ? `https://doi.org/${paper.doi}` : undefined),
		],
	];
	const body = fields
		.filter(([, value]) => value)
		.map(([name, value]) => `  ${name} = {${value}}`)
		.join(",\n");
	return `@${conference ? "inproceedings" : "article"}{${key},\n${body}\n}`;
}

export function papersToBibtex(papers: Paper[]) {
	const taken = new Set<string>();
	const entries = papers.map((paper) =>
		paperToBibtex(paper, citationKey(paper, taken)),
	);
	return `% Exported from Re:Gap — ${papers.length} ${papers.length === 1 ? "reference" : "references"}\n\n${entries.join("\n\n")}\n`;
}

/** IEEE-style reference text for reports, e.g. E. Abdukhamidov et al., "Title," Venue, 2024, doi: … */
export function formatReference(paper: Paper) {
	const authors = paper.authors.split(/\s*,\s*|\s+and\s+/).filter(Boolean);
	const shown =
		authors.length > 3 ? `${authors[0]} et al.` : authors.join(", ");
	return `${shown}, “${paper.title},” ${paper.venue}${paper.year ? `, ${paper.year}` : ""}${paper.doi ? `, doi: ${paper.doi}` : ""}.`;
}
