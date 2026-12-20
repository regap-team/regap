import { citationKey, paperToBibtex } from "./citations.ts";
import {
	type CustomTerm,
	experimentCoverage,
	FACET_IDS,
	paperCoverage,
} from "./coverage.ts";
import {
	bibtexKeys,
	comparisonRows,
	comparisonTableLatex,
} from "./coverage-export.ts";
import { type ExperimentSetup, SETUP_FIELDS } from "./experiment-setup.ts";
import { latexEscape, oneLine } from "./latex.ts";
import {
	currentGapReview,
	type Experiment,
	gapReviewLabel,
	isUserPaper,
	summarizeResults,
} from "./research-data.ts";
import type { Evidence, Paper } from "./research-models";
import { epsilonSummary } from "./results-import.ts";
import { setupLatex } from "./setup-export.ts";
import {
	citationAuthor,
	evidenceKindLabels,
	type TraceChain,
} from "./traceability.ts";

/**
 * A LaTeX project for writing up one research gap: the linked passages as
 * page-cited quotations, the gap as recorded, a comparison table, the
 * recorded results and the reproducibility appendix. It is a scaffold, not
 * generated prose: the only text in it is the researcher's own records and
 * verbatim quotations.
 */

export type KitFile = { path: string; content: string };

export type PaperKit = {
	files: KitFile[];
	/** Suggested name for the .zip download. */
	fileName: string;
	papers: number;
	quotes: number;
	experiments: number;
	/** Linked papers left out because they are illustrative sample records. */
	skippedPapers: number;
};

/** "p. 3963, Abstract" → "p.~3963"; "pp. 187–189" → "pp.~187--189". */
export function citePage(location: string): string | undefined {
	const match = location.match(
		/^\s*(?:(pp?)\.?|pages?)\s*(\d+)(?:\s*[-–—]+\s*(\d+))?/i,
	);
	if (!match) return undefined;
	const [, prefix, from, to] = match;
	if (to) return `pp.~${from}--${to}`;
	return `${prefix?.toLowerCase() === "pp" ? "pp" : "p"}.~${from}`;
}

function firstPage(location: string): number {
	const page = location.match(/\d+/)?.[0];
	return page ? Number(page) : Number.POSITIVE_INFINITY;
}

function comment(text: string): string {
	return `% ${oneLine(text)}`;
}

function slug(text: string, max = 40): string {
	return (
		text
			.normalize("NFKD")
			.replace(/[^\x20-\x7e]/g, "")
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-+|-+$/g, "")
			.slice(0, max)
			.replace(/-+$/g, "") || "gap"
	);
}

function authorText(paper: Paper): string {
	return citationAuthor(paper.authors).replace(" & ", " and ");
}

function relatedWork(
	papers: Paper[],
	passages: Map<string, Evidence[]>,
	keys: Map<string, string>,
	hasComparison: boolean,
): string {
	const lines = [
		"% Related work drafted by ReGap from the passages linked to this gap.",
		"% Each quotation is verbatim, with the page from its saved location.",
		"% Rewrite this section in your own words: keep a quotation only where the",
		"% exact wording matters, and keep each \\cite and page either way.",
		"\\section{Related Work}",
		"\\label{sec:related-work}",
		"",
	];
	for (const paper of papers) {
		const key = keys.get(paper.id) as string;
		lines.push(
			comment(
				`${paper.authors} (${paper.year}). ${paper.title}. ${paper.venue}.`,
			),
			`\\paragraph{${latexEscape(authorText(paper))}~\\cite{${key}}.}`,
		);
		const list = passages.get(paper.id) ?? [];
		if (list.length === 0) {
			lines.push("% No passage from this paper is linked to the gap yet.", "");
			continue;
		}
		lines.push("\\begin{itemize}");
		for (const evidence of list) {
			const page = citePage(evidence.location);
			lines.push(
				`  ${comment(
					`${evidenceKindLabels[evidence.kind]}, ${evidence.location}${evidence.verified ? ", checked against the source" : ", NOT yet checked against the source"}`,
				)}`,
				`  \\item \\textit{${evidenceKindLabels[evidence.kind]}.} \`\`${latexEscape(evidence.quote)}''~\\cite${page ? `[${page}]` : ""}{${key}}`,
			);
		}
		lines.push("\\end{itemize}", "");
	}
	if (hasComparison)
		lines.push(
			"Table~\\ref{tab:related-work} lists what the saved method and result passages of each work name.",
			"",
			"\\input{tables/comparison}",
			"",
		);
	return lines.join("\n");
}

function researchGap(chain: TraceChain): string {
	const { gap } = chain;
	const review = currentGapReview(gap);
	const lines = [
		comment(
			`Recorded in ReGap as: ${gapReviewLabel(gap)}${review ? ` (${review.createdAt.slice(0, 10)})` : ""}.`,
		),
		"% The question and description are your own words from ReGap. A retained",
		"% gap is a candidate for investigation, not a claim of novelty.",
		"\\section{Research Gap}",
		"\\label{sec:gap}",
		"",
		`\\paragraph{Research question.} ${latexEscape(gap.title)}`,
		"",
		latexEscape(gap.description),
		"",
		comment(`What to check next: ${gap.nextStep}`),
	];
	for (const item of gap.reviews ?? [])
		lines.push(
			comment(
				`Review ${item.createdAt.slice(0, 10)}, ${item.decision}: ${item.rationale}`,
			),
			comment(`  Search recorded: ${item.query}`),
		);
	lines.push("");
	return lines.join("\n");
}

function experimentsSection(experiments: Experiment[]): string {
	if (experiments.length === 0)
		return [
			"\\section{Experiments}",
			"\\label{sec:experiments}",
			"% No experiment is linked to this gap in ReGap yet.",
			"",
		].join("\n");
	return [
		"\\section{Experiments}",
		"\\label{sec:experiments}",
		"% Describe the setup and discuss the results in your own words.",
		"",
		"Table~\\ref{tab:results} lists the results recorded for each experiment, and Appendix~\\ref{app:reproducibility} gives what is needed to rerun them.",
		"",
		"\\input{tables/results}",
		"",
	].join("\n");
}

function resultsTable(experiments: Experiment[]): string {
	const summaries = experiments.map((experiment) => ({
		experiment,
		summary: summarizeResults(experiment.results ?? []),
		epsilon: epsilonSummary(experiment.results ?? []),
	}));
	const metrics = new Set(
		summaries
			.map(({ summary }) => summary.similarityMetric?.trim())
			.filter((metric): metric is string => Boolean(metric)),
	);
	const metric =
		metrics.size === 1 ? ([...metrics][0] as string) : "similarity";
	const rows = summaries.map(({ experiment, summary, epsilon }) => {
		const shift = summary.meanConfidenceShift * 100;
		const cells = summary.samples
			? [
					String(summary.samples),
					`${(summary.flipRate * 100).toFixed(1)}\\%`,
					`${shift < 0 ? "$-$" : "+"}${Math.abs(shift).toFixed(1)}`,
					summary.meanSimilarity === null
						? "--"
						: summary.meanSimilarity.toFixed(3),
				]
			: ["0", "--", "--", "--"];
		return [
			comment(
				`${experiment.title}: ${summary.samples} samples${epsilon ? ` at epsilon ${epsilon}` : ""}`,
			),
			`    ${latexEscape(experiment.title)} & ${cells.join(" & ")} \\\\`,
		];
	});
	return [
		"% Results recorded in ReGap. Needs \\usepackage{booktabs,tabularx}.",
		"% If your full evaluation used more samples, report those numbers instead.",
		"\\begin{table}[ht]",
		"  \\centering",
		"  \\small",
		`  \\caption{Results recorded for each experiment. Changed: share of samples whose predicted class changed under the attack. Conf.\\ shift: mean perturbed minus original prediction confidence, in percentage points. Mean ${latexEscape(metric)}: mean similarity between the explanation heatmaps of the original and perturbed input.}`,
		"  \\label{tab:results}",
		"  \\begin{tabularx}{\\linewidth}{@{}>{\\raggedright\\arraybackslash}Xrrrr@{}}",
		"    \\toprule",
		`    Experiment & Samples & Changed & Conf.\\ shift & Mean ${latexEscape(metric)} \\\\`,
		"    \\midrule",
		...rows.flat(),
		"    \\bottomrule",
		"  \\end{tabularx}",
		"\\end{table}",
		"",
	].join("\n");
}

const SHARED_FIELDS = SETUP_FIELDS.filter((field) => field.id !== "epsilon");

/** Experiments whose run setups agree on everything except ε share one table. */
function setupGroups(experiments: Experiment[]): Experiment[][] {
	const groups: Experiment[][] = [];
	for (const experiment of experiments) {
		const setup = experiment.setup as ExperimentSetup;
		const group = groups.find((list) => {
			const other = list[0]?.setup as ExperimentSetup;
			return SHARED_FIELDS.every(
				(field) => setup[field.id] === other[field.id],
			);
		});
		if (group) group.push(experiment);
		else groups.push([experiment]);
	}
	return groups;
}

function reproducibilityAppendix(experiments: Experiment[]): string {
	const recorded = experiments.filter((experiment) => experiment.setup);
	const lines = [
		"% From the Run setup card of each experiment in ReGap.",
		"\\section{Reproducibility Details}",
		"\\label{app:reproducibility}",
		"",
	];
	if (recorded.length === 0)
		lines.push(
			"% No experiment linked to this gap has a run setup yet. In ReGap, open the",
			"% experiment and use Fill from metrics.json on its Reproducibility card.",
			"",
		);
	setupGroups(recorded).forEach((group, index) => {
		const first = group[0] as Experiment;
		if (group.length === 1) {
			lines.push(setupLatex(first, first.setup));
			return;
		}
		const budgets = [
			...new Set(group.map((experiment) => experiment.setup?.epsilon)),
		].filter((value): value is string => Boolean(value));
		lines.push(
			...group.map((experiment) =>
				comment(`In this table: ${experiment.title}`),
			),
			setupLatex(
				{
					id: `experiment-group-${index + 1}`,
					title: `${group.length} experiments that differ only in the budget (ε)`,
				},
				{ ...(first.setup as ExperimentSetup), epsilon: budgets.join(", ") },
			),
		);
	});
	for (const experiment of experiments)
		if (!experiment.setup)
			lines.push(comment(`No run setup recorded for: ${experiment.title}`));
	return `${lines.join("\n").replace(/\n+$/, "")}\n`;
}

function mainTex(
	chain: TraceChain,
	generatedAt: Date,
	has: { papers: boolean; experiments: boolean },
) {
	return [
		"% !TEX program = pdflatex",
		comment(
			`Paper kit exported from ReGap on ${generatedAt.toISOString().slice(0, 10)} for the research gap:`,
		),
		comment(`  ${chain.gap.title}`),
		"% Compiles with pdfLaTeX, Overleaf's default. To use your venue's template",
		"% instead, copy the \\input lines and references.bib into it, load booktabs",
		"% and tabularx, and switch \\bibliographystyle to the venue's style.",
		"\\documentclass[11pt]{article}",
		"\\usepackage[T1]{fontenc}",
		"\\usepackage{lmodern}",
		"\\usepackage[margin=1in]{geometry}",
		"\\usepackage{booktabs}",
		"\\usepackage{tabularx}",
		"\\usepackage[hidelinks]{hyperref}",
		"",
		`\\title{${latexEscape(chain.gap.title)}}`,
		"\\author{Author names}",
		"\\date{\\today}",
		"",
		"\\begin{document}",
		"\\maketitle",
		"",
		"\\begin{abstract}",
		"% Write your abstract here.",
		"\\end{abstract}",
		"",
		"\\section{Introduction}",
		"% Motivate the research question in your own words.",
		"",
		"\\input{sections/related-work}",
		"\\input{sections/research-gap}",
		"\\input{sections/experiments}",
		"",
		...(has.papers
			? ["\\bibliographystyle{plain}", "\\bibliography{references}"]
			: [
					"% Add \\bibliography{references} once papers are linked to the gap.",
				]),
		...(has.experiments
			? ["", "\\appendix", "\\input{appendix/reproducibility}"]
			: []),
		"\\end{document}",
		"",
	].join("\n");
}

const FILE_NOTES: Record<string, string> = {
	"main.tex": "The document that puts the parts together",
	"references.bib":
		"BibTeX entries for the cited papers. Keys match ReGap's Paper library export. Accents and symbols are TeX commands, so any bibliography style works with pdfLaTeX",
	"sections/related-work.tex":
		"The linked passages, verbatim and grouped by paper, each cited with its page",
	"sections/research-gap.tex":
		"The research question and description as recorded, with the review history as comments",
	"sections/experiments.tex": "Inputs the results table",
	"tables/comparison.tex":
		"What each work's saved method and result passages name: attacks, explainers, models, datasets and more",
	"tables/results.tex": "Results recorded for each experiment",
	"appendix/reproducibility.tex":
		"Run setup tables: dataset, subset hash, checkpoint, ε, seed, commit, command, software and hardware",
};

function readme(
	chain: TraceChain,
	paths: string[],
	counts: { papers: number; quotes: number; experiments: number },
	skippedPapers: number,
	generatedAt: Date,
) {
	return [
		`# Paper kit: ${oneLine(chain.gap.title)}`,
		"",
		`Exported from ReGap on ${generatedAt.toISOString().slice(0, 10)}: ${counts.papers} ${counts.papers === 1 ? "paper" : "papers"}, ${counts.quotes} quoted ${counts.quotes === 1 ? "passage" : "passages"} and ${counts.experiments} ${counts.experiments === 1 ? "experiment" : "experiments"} linked to this gap.${skippedPapers ? ` ${skippedPapers} illustrative sample ${skippedPapers === 1 ? "paper was" : "papers were"} left out.` : ""}`,
		"",
		"Open `main.tex` in Overleaf (or compile it with pdfLaTeX and BibTeX). To use your venue's template instead, copy the `\\input` lines and `references.bib` into it and load `booktabs` and `tabularx`.",
		"",
		"| File | What it holds |",
		"| --- | --- |",
		...paths.map((path) => `| \`${path}\` | ${FILE_NOTES[path] ?? ""} |`),
		"",
		"## Before you submit",
		"",
		"- Rewrite the related work in your own words. The quotations are a scaffold: keep one only where the exact wording matters, and keep its `\\cite` and page.",
		"- An empty cell in the comparison table means no saved passage names that item, not that the paper did not do it.",
		"- Check each BibTeX entry against the publisher's page.",
		"- The results table summarises the samples recorded in ReGap. If your full evaluation used more samples, report those numbers instead.",
		"",
	].join("\n");
}

export function buildPaperKit(
	chain: TraceChain,
	options: {
		/** All papers in the library, so keys match Paper library → BibTeX. */
		libraryPapers: Paper[];
		customTerms?: CustomTerm[];
		generatedAt?: Date;
	},
): PaperKit {
	const generatedAt = options.generatedAt ?? new Date();
	const custom = options.customTerms ?? [];
	const keys = bibtexKeys(options.libraryPapers);
	const taken = new Set(keys.values());
	const papers = chain.papers
		.filter(isUserPaper)
		.sort(
			(a, b) => a.year - b.year || authorText(a).localeCompare(authorText(b)),
		);
	for (const paper of papers)
		if (!keys.has(paper.id)) keys.set(paper.id, citationKey(paper, taken));

	const passages = new Map<string, Evidence[]>();
	for (const { paper, evidence } of chain.evidence) {
		if (!papers.includes(paper)) continue;
		passages.set(paper.id, [...(passages.get(paper.id) ?? []), evidence]);
	}
	for (const [id, list] of passages)
		passages.set(
			id,
			list
				.map((evidence, index) => ({ evidence, index }))
				.sort(
					(a, b) =>
						firstPage(a.evidence.location) - firstPage(b.evidence.location) ||
						a.index - b.index,
				)
				.map(({ evidence }) => evidence),
		);
	const quotes = [...passages.values()].reduce(
		(sum, list) => sum + list.length,
		0,
	);

	const paperSources = papers.map((paper) => paperCoverage(paper, custom));
	const experimentSources = chain.experiments.map((experiment) =>
		experimentCoverage(experiment, custom),
	);
	const facets = FACET_IDS.filter(
		(facet) =>
			paperSources.some(
				(source) => Object.keys(source.mentions[facet]).length > 0,
			) || experimentSources.some((source) => source.values[facet].length > 0),
	).slice(0, 5);
	const rows = comparisonRows(paperSources, experimentSources, facets, custom);
	const hasComparison = facets.length > 0 && rows.some((row) => row.paper);

	const experiments = chain.experiments;
	const counts = {
		papers: papers.length,
		quotes,
		experiments: experiments.length,
	};
	const skippedPapers = chain.papers.length - papers.length;
	const files: KitFile[] = [
		{
			path: "main.tex",
			content: mainTex(chain, generatedAt, {
				papers: papers.length > 0,
				experiments: experiments.length > 0,
			}),
		},
		...(papers.length
			? [
					{
						path: "references.bib",
						content: `% Exported from ReGap for "${oneLine(chain.gap.title)}"\n\n${papers
							.map((paper) =>
								paperToBibtex(paper, keys.get(paper.id) as string, {
									ascii: true,
								}),
							)
							.join("\n\n")}\n`,
					},
				]
			: []),
		{
			path: "sections/related-work.tex",
			content: relatedWork(papers, passages, keys, hasComparison),
		},
		{ path: "sections/research-gap.tex", content: researchGap(chain) },
		{
			path: "sections/experiments.tex",
			content: experimentsSection(experiments),
		},
		...(hasComparison
			? [
					{
						path: "tables/comparison.tex",
						content: comparisonTableLatex(rows, facets, keys, generatedAt),
					},
				]
			: []),
		...(experiments.length
			? [
					{ path: "tables/results.tex", content: resultsTable(experiments) },
					{
						path: "appendix/reproducibility.tex",
						content: reproducibilityAppendix(experiments),
					},
				]
			: []),
	];
	files.push({
		path: "README.md",
		content: readme(
			chain,
			files.map((item) => item.path),
			counts,
			skippedPapers,
			generatedAt,
		),
	});
	return {
		files,
		fileName: `regap-paper-kit-${slug(chain.gap.title)}.zip`,
		...counts,
		skippedPapers,
	};
}
