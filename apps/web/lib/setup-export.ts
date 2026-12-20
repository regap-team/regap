import {
	type ExperimentSetup,
	inlineLabel,
	SETUP_FIELDS,
	setupCompleteness,
} from "./experiment-setup.ts";
import { latexEscape, oneLine } from "./latex.ts";

export { latexEscape };

function markdownCell(text: string, mono: boolean) {
	const value = oneLine(text).replaceAll("|", "\\|");
	if (!mono) return value;
	const fence = value.includes("`") ? "``" : "`";
	return `${fence}${fence === "``" ? ` ${value} ` : value}${fence}`;
}

function recordedLine(setup: ExperimentSetup | undefined) {
	const score = setupCompleteness(setup);
	return `${score.recorded} of ${score.required} required items recorded${
		score.missing.length
			? ` (missing: ${score.missing.map((field) => inlineLabel(field.label)).join(", ")})`
			: ""
	}.`;
}

/** A Markdown table for a README or a results notebook. */
export function setupMarkdown(
	setup: ExperimentSetup | undefined,
	options: { title?: string; heading?: string } = {},
): string {
	const lines = [
		`${options.heading ?? "####"} Reproducibility${options.title ? `: ${oneLine(options.title)}` : ""}`,
		"",
		"| Item | Value |",
		"| --- | --- |",
	];
	for (const field of SETUP_FIELDS) {
		const value = setup?.[field.id];
		lines.push(
			`| ${field.label} | ${value ? markdownCell(value, field.mono === true) : "_not recorded_"} |`,
		);
	}
	lines.push(
		"",
		`${recordedLine(setup)}${setup?.source ? ` Source: ${oneLine(setup.source)}.` : ""}`,
		"",
	);
	return lines.join("\n");
}

/** Monospace value; long hashes may break every 8 characters. */
function latexMono(text: string): string {
	const value = oneLine(text);
	const hash = /^(?:sha\d+:)?[0-9a-f]{16,}$/i.test(value);
	const escaped = hash
		? (value.match(/.{1,8}/g) ?? []).map(latexEscape).join("\\allowbreak{}")
		: latexEscape(value);
	// "-{}-" keeps "--epochs" from turning into an en dash in T1 fonts.
	return `\\texttt{${escaped.replace(/-(?=-)/g, "-{}")}}`;
}

function latexLabel(id: string) {
	const slug = id
		.replace(/^experiment-/, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 60);
	return `tab:repro-${slug || "experiment"}`;
}

/** A booktabs table for a paper's reproducibility appendix. */
export function setupLatex(
	experiment: { id: string; title: string },
	setup: ExperimentSetup | undefined,
): string {
	const rows = SETUP_FIELDS.map((field) => {
		const value = setup?.[field.id];
		const cell = value
			? field.mono
				? latexMono(value)
				: latexEscape(value)
			: "\\emph{not recorded}";
		// Ragged-right values avoid stretched spacing in the narrow column;
		// \tabularnewline still ends the row after \raggedright.
		return `    ${latexEscape(field.label)} & \\raggedright ${cell}\\tabularnewline`;
	});
	return [
		`% Reproducibility details exported from ReGap. ${recordedLine(setup)}`,
		...(setup?.source ? [`% Source: ${oneLine(setup.source)}`] : []),
		"% Needs \\usepackage{booktabs} in the preamble.",
		"\\begin{table}[ht]",
		"  \\centering",
		"  \\small",
		`  \\caption{Reproducibility details: ${latexEscape(experiment.title)}.}`,
		`  \\label{${latexLabel(experiment.id)}}`,
		"  \\begin{tabular}{@{}p{0.27\\linewidth}p{0.67\\linewidth}@{}}",
		"    \\toprule",
		"    Item & Value \\\\",
		"    \\midrule",
		...rows,
		"    \\bottomrule",
		"  \\end{tabular}",
		"\\end{table}",
		"",
	].join("\n");
}
