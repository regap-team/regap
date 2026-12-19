import {
	type ExperimentSetup,
	inlineLabel,
	SETUP_FIELDS,
	setupCompleteness,
} from "./experiment-setup.ts";

function oneLine(text: string) {
	return text.replace(/\s+/g, " ").trim();
}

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

const LATEX_TEXT: Record<string, string> = {
	"\\": "\\textbackslash{}",
	"{": "\\{",
	"}": "\\}",
	$: "\\$",
	"&": "\\&",
	"#": "\\#",
	"^": "\\textasciicircum{}",
	_: "\\_",
	"%": "\\%",
	"~": "\\textasciitilde{}",
	"<": "\\textless{}",
	">": "\\textgreater{}",
	"|": "\\textbar{}",
	ε: "$\\varepsilon$",
	"×": "$\\times$",
	"±": "$\\pm$",
	"≥": "$\\geq$",
	"≤": "$\\leq$",
	"≈": "$\\approx$",
	"→": "$\\rightarrow$",
	"∞": "$\\infty$",
	"∇": "$\\nabla$",
	"·": "$\\cdot$",
	"–": "--",
	"—": "---",
	"…": "\\ldots{}",
	"‘": "`",
	"’": "'",
	"“": "``",
	"”": "''",
	"°": "\\textdegree{}",
	"−": "-",
	"′": "'",
	"²": "\\textsuperscript{2}",
	"³": "\\textsuperscript{3}",
	"∈": "$\\in$",
	"≠": "$\\neq$",
	"√": "$\\surd$",
	"∑": "$\\sum$",
	"∂": "$\\partial$",
	ℓ: "$\\ell$",
	"‖": "$\\|$",
	"∥": "$\\|$",
	"∼": "$\\sim$",
	"⊙": "$\\odot$",
	"⊕": "$\\oplus$",
	"½": "1/2",
	"¼": "1/4",
	"¾": "3/4",
	µ: "$\\mu$",
	"©": "\\textcopyright{}",
	"®": "\\textregistered{}",
};

const GREEK: Record<string, string> = {
	α: "alpha",
	β: "beta",
	γ: "gamma",
	δ: "delta",
	ζ: "zeta",
	η: "eta",
	θ: "theta",
	ι: "iota",
	κ: "kappa",
	λ: "lambda",
	μ: "mu",
	ν: "nu",
	ξ: "xi",
	π: "pi",
	ρ: "rho",
	σ: "sigma",
	τ: "tau",
	υ: "upsilon",
	φ: "phi",
	χ: "chi",
	ψ: "psi",
	ω: "omega",
	Γ: "Gamma",
	Δ: "Delta",
	Θ: "Theta",
	Λ: "Lambda",
	Ξ: "Xi",
	Π: "Pi",
	Σ: "Sigma",
	Φ: "Phi",
	Ψ: "Psi",
	Ω: "Omega",
};

function latexChar(char: string): string {
	const mapped = LATEX_TEXT[char];
	if (mapped !== undefined) return mapped;
	const greek = GREEK[char];
	if (greek) return `$\\${greek}$`;
	const code = char.codePointAt(0) ?? 0;
	// ASCII and Latin-1 letters work in pdfLaTeX; anything else is reduced to
	// its base letter (ő → o) or dropped as "?" so the table always compiles.
	if (
		code < 0x80 ||
		(code >= 0xc0 && code <= 0xff && code !== 0xd7 && code !== 0xf7)
	)
		return char;
	const base = char.normalize("NFKD").replace(/[^\x20-\x7e]/g, "");
	return base
		? [...base].map((part) => LATEX_TEXT[part] ?? part).join("")
		: "?";
}

/** Escape text for LaTeX, so the table compiles with pdfLaTeX. */
export function latexEscape(text: string): string {
	return [...oneLine(text)].map(latexChar).join("");
}

/** Monospace value; long hashes may break every 8 characters. */
function latexMono(text: string): string {
	const value = oneLine(text);
	const hash = /^(?:sha\d+:)?[0-9a-f]{16,}$/i.test(value);
	const escaped = hash
		? (value.match(/.{1,8}/g) ?? []).map(latexEscape).join("\\allowbreak{}")
		: latexEscape(value);
	return `\\texttt{${escaped}}`;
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
