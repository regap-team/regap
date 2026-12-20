/** LaTeX text helpers shared by the table exports and the paper kit. All
 * output compiles with pdfLaTeX. */

export function oneLine(text: string) {
	return text.replace(/\s+/g, " ").trim();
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

/** LaTeX for a non-ASCII symbol or Greek letter, or undefined if there is none. */
export function latexSymbol(char: string): string | undefined {
	if ((char.codePointAt(0) ?? 0) < 0x80) return undefined;
	const mapped = LATEX_TEXT[char];
	if (mapped !== undefined) return mapped;
	const greek = GREEK[char];
	return greek ? `$\\${greek}$` : undefined;
}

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

const TEX_ACCENTS: Record<string, string> = {
	"\u0300": "`",
	"\u0301": "'",
	"\u0302": "^",
	"\u0303": "~",
	"\u0304": "=",
	"\u0306": "u",
	"\u0307": ".",
	"\u0308": '"',
	"\u030a": "r",
	"\u030b": "H",
	"\u030c": "v",
	"\u0323": "d",
	"\u0327": "c",
	"\u0328": "k",
	"\u0331": "b",
};

const TEX_LETTERS: Record<string, string> = {
	ß: "{\\ss}",
	æ: "{\\ae}",
	Æ: "{\\AE}",
	œ: "{\\oe}",
	Œ: "{\\OE}",
	ø: "{\\o}",
	Ø: "{\\O}",
	ł: "{\\l}",
	Ł: "{\\L}",
	ı: "{\\i}",
	đ: "d",
	Đ: "D",
	ð: "d",
	Ð: "D",
	þ: "th",
	Þ: "Th",
};

const COMBINING = /^\p{M}$/u;

/**
 * Plain-ASCII TeX for BibTeX fields whose specials are already escaped:
 * "Gödel" becomes "G{\\"{o}}del" and "ε" becomes "{$\\varepsilon$}", so every
 * bibliography style (including ones that abbreviate first names) works
 * with pdfLaTeX. Characters with no TeX form become "?".
 */
export function texAscii(value: string): string {
	let out = "";
	for (const char of value.normalize("NFC")) {
		if ((char.codePointAt(0) ?? 0) < 0x80) {
			out += char;
			continue;
		}
		if (COMBINING.test(char)) continue;
		const named = TEX_LETTERS[char] ?? latexSymbol(char);
		if (named !== undefined) {
			out += named.startsWith("$") ? `{${named}}` : named;
			continue;
		}
		const [base = "", ...marks] = [...char.normalize("NFD")];
		const accents = marks.map((mark) => TEX_ACCENTS[mark]);
		if (
			(base.codePointAt(0) ?? 0) < 0x80 &&
			accents.length > 0 &&
			accents.every((accent) => accent !== undefined)
		) {
			const letter = base === "i" ? "\\i" : base === "j" ? "\\j" : base;
			out += `{${accents.reduce((inner, accent) => `\\${accent}{${inner}}`, letter)}}`;
			continue;
		}
		out += char.normalize("NFKD").replace(/[^\x20-\x7e]/g, "") || "?";
	}
	return out;
}
