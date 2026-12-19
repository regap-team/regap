import { citationKey, formatReference } from "./citations.ts";
import {
	inlineLabel,
	SETUP_FIELDS,
	setupCompleteness,
} from "./experiment-setup.ts";
import {
	currentGapReview,
	gapReviewLabel,
	predictionFlipped,
	summarizeResults,
} from "./research-data.ts";
import type { Paper } from "./research-models";
import type { TraceChain } from "./traceability.ts";

export function escapeHtml(value: string) {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

const percent = (value: number) => `${(value * 100).toFixed(1)}%`;

function formatEpsilon(value: number) {
	const scaled = value * 255;
	return Math.abs(scaled - Math.round(scaled)) < 1e-3
		? `${Math.round(scaled)}/255`
		: value.toFixed(4);
}

const STYLE = `
:root { color-scheme: light; }
* { box-sizing: border-box; }
body { margin: 0; background: #f5f6fa; color: #171e32; font: 13px/1.6 "Iowan Old Style", "Palatino Linotype", Georgia, serif; }
main { max-width: 820px; margin: 0 auto; padding: 48px 56px 64px; background: #fff; }
header.report { border-bottom: 2px solid #171e32; padding-bottom: 18px; margin-bottom: 26px; }
.kicker, h3, .meta, table, .stage, .toolbar, .status { font-family: "Inter", "Helvetica Neue", Arial, sans-serif; }
.kicker { font-size: 10px; letter-spacing: 1.6px; text-transform: uppercase; color: #56617c; }
h1 { margin: 6px 0 6px; font-size: 26px; line-height: 1.2; letter-spacing: -0.4px; }
h2 { margin: 34px 0 6px; font-size: 19px; line-height: 1.3; page-break-after: avoid; }
h3 { margin: 20px 0 8px; font-size: 11px; letter-spacing: 1.2px; text-transform: uppercase; color: #56617c; page-break-after: avoid; }
.meta { font-size: 11px; color: #56617c; }
.chain { page-break-inside: auto; border-top: 1px solid #e3e7f0; margin-top: 30px; }
.stages { display: flex; gap: 6px; margin: 10px 0 4px; }
.stage { padding: 3px 9px; border: 1px solid #e3e7f0; border-radius: 999px; font-size: 10px; color: #76819c; }
.stage.done { border-color: #147e83; color: #147e83; }
.status { font-size: 11px; color: #147e83; font-weight: 600; }
.status.partial { color: #b76544; }
blockquote { margin: 10px 0; padding: 6px 0 6px 14px; border-left: 3px solid #6653dd; font-size: 14px; page-break-inside: avoid; }
blockquote footer { margin-top: 4px; font: 11px "Inter", Arial, sans-serif; color: #56617c; }
.note { margin: 2px 0 0; font-style: italic; color: #56617c; }
dl { margin: 8px 0; display: grid; grid-template-columns: 120px 1fr; gap: 4px 14px; }
dt { font: 600 11px "Inter", Arial, sans-serif; color: #56617c; }
dd { margin: 0; }
table { width: 100%; border-collapse: collapse; margin: 8px 0 4px; font-size: 11px; }
th, td { padding: 6px 8px 6px 0; border-bottom: 1px solid #ecedf4; text-align: left; vertical-align: top; }
th { font-size: 9.5px; letter-spacing: 0.8px; text-transform: uppercase; color: #56617c; }
td.num { font-variant-numeric: tabular-nums; }
table.setup th { width: 28%; font-weight: 600; color: #56617c; }
td.mono { font-family: ui-monospace, "SFMono-Regular", Menlo, monospace; font-size: 10px; overflow-wrap: anywhere; }
h4 { margin: 14px 0 2px; font: 600 12px "Inter", "Helvetica Neue", Arial, sans-serif; }
ol.refs { padding-left: 22px; }
ol.refs li { margin-bottom: 6px; }
.missing { color: #b42318; font-family: "Inter", Arial, sans-serif; font-size: 11px; }
.toolbar { position: sticky; top: 0; display: flex; justify-content: flex-end; gap: 8px; padding: 10px; background: #171e32; }
.toolbar button { padding: 7px 14px; border: 0; border-radius: 8px; background: #fff; color: #171e32; font-weight: 600; cursor: pointer; }
@media print {
  body { background: #fff; }
  main { padding: 0; max-width: none; }
  .toolbar { display: none; }
  a { color: inherit; text-decoration: none; }
  @page { margin: 18mm 16mm; }
}
`;

/**
 * A self-contained, print-ready HTML report of every research chain:
 * question → quoted evidence (with pages and check status) → experiments and
 * logged results, followed by a numbered reference list.
 */
/** The recorded run setup of one experiment, for the printed report. */
function setupTable(setup: TraceChain["experiments"][number]["setup"]) {
	if (!setup) return "";
	const score = setupCompleteness(setup);
	const rows = SETUP_FIELDS.filter((field) => setup[field.id])
		.map(
			(field) =>
				`<tr><th>${escapeHtml(field.label)}</th><td${field.mono ? ' class="mono"' : ""}>${escapeHtml(setup[field.id] ?? "")}</td></tr>`,
		)
		.join("");
	const missing = score.missing.length
		? `; missing: ${escapeHtml(score.missing.map((field) => inlineLabel(field.label)).join(", "))}`
		: "";
	return `<h4>Reproducibility</h4><p class="meta">${score.recorded} of ${score.required} required items recorded${missing}${setup.source ? ` · Source: ${escapeHtml(setup.source)}` : ""}</p><table class="setup"><tbody>${rows}</tbody></table>`;
}

export function buildTraceReportHtml(
	chains: TraceChain[],
	options: { generatedAt: Date; title?: string },
): string {
	const references: Paper[] = [];
	const refNumber = new Map<string, number>();
	const cite = (paper: Paper) => {
		if (!refNumber.has(paper.id)) {
			references.push(paper);
			refNumber.set(paper.id, references.length);
		}
		return `[${refNumber.get(paper.id)}]`;
	};
	const traced = chains.filter((chain) => chain.completeStages.length === 4);
	const passages = chains.reduce(
		(sum, chain) => sum + chain.evidence.length,
		0,
	);
	const checked = chains.reduce(
		(sum, chain) => sum + chain.verifiedEvidenceCount,
		0,
	);

	const sections = chains.map((chain, index) => {
		const review = currentGapReview(chain.gap);
		const stages = (["paper", "evidence", "gap", "experiment"] as const)
			.map(
				(stage) =>
					`<span class="stage${chain.completeStages.includes(stage) ? " done" : ""}">${stage[0]?.toUpperCase()}${stage.slice(1)}</span>`,
			)
			.join("");
		const sources = chain.papers.length
			? `<ul>${chain.papers.map((paper) => `<li>${escapeHtml(paper.title)} ${cite(paper)}</li>`).join("")}</ul>`
			: `<p class="missing">No source paper linked.</p>`;
		const evidence = chain.evidence.length
			? chain.evidence
					.map(
						({ evidence: item, paper }) =>
							`<blockquote>“${escapeHtml(item.quote)}”<footer>${escapeHtml(item.kind)} · ${escapeHtml(paper.authors.split(",")[0] ?? "")}${paper.authors.includes(",") ? " et al." : ""} ${cite(paper)}, ${escapeHtml(item.location)} · ${item.verified ? "source-checked" : "awaiting source check"}</footer>${item.note ? `<p class="note">${escapeHtml(item.note)}</p>` : ""}</blockquote>`,
					)
					.join("")
			: `<p class="missing">No quoted passage linked yet.</p>`;
		const experiments = chain.experiments.length
			? chain.experiments
					.map((experiment) => {
						const results = experiment.results ?? [];
						const summary = summarizeResults(results);
						const table = results.length
							? `<table><thead><tr><th>Sample</th><th>True label</th><th>Original</th><th>Perturbed</th><th>Similarity</th></tr></thead><tbody>${results
									.slice(0, 12)
									.map(
										(result) =>
											`<tr><td>${escapeHtml(result.sampleId)}</td><td>${escapeHtml(result.trueLabel)}</td><td>${escapeHtml(result.original.predictedLabel)} (${percent(result.original.confidence)})</td><td>${predictionFlipped(result) ? "<strong>" : ""}${escapeHtml(result.perturbed.predictedLabel)} (${percent(result.perturbed.confidence)})${predictionFlipped(result) ? "</strong>" : ""}</td><td class="num">${result.similarity ? `${escapeHtml(result.similarity.metric)} ${result.similarity.value.toFixed(3)}` : "—"}</td></tr>`,
									)
									.join(
										"",
									)}</tbody></table>${results.length > 12 ? `<p class="meta">Showing 12 of ${results.length} logged samples.</p>` : ""}`
							: "";
						const attack = results[0]
							? ` · ${escapeHtml(results[0].attack)}, ε = ${formatEpsilon(results[0].epsilon)}`
							: "";
						return `<h3>Experiment: ${escapeHtml(experiment.title)}</h3><dl><dt>Status</dt><dd>${escapeHtml(experiment.status.replace("-", " "))}${attack}</dd><dt>Hypothesis</dt><dd>${escapeHtml(experiment.hypothesis)}</dd><dt>Baseline</dt><dd>${escapeHtml(experiment.baseline)}</dd><dt>Success metric</dt><dd>${escapeHtml(experiment.metric)}</dd>${
							results.length
								? `<dt>Logged results</dt><dd>${summary.samples} samples · prediction changed ${percent(summary.flipRate)} · mean confidence shift ${(summary.meanConfidenceShift * 100).toFixed(1)} pts${summary.meanSimilarity !== null ? ` · mean ${escapeHtml(summary.similarityMetric ?? "")} ${summary.meanSimilarity.toFixed(3)}` : ""}</dd>`
								: ""
						}</dl>${table}${setupTable(experiment.setup)}`;
					})
					.join("")
			: `<p class="missing">No experiment planned yet.</p>`;
		const broken =
			chain.missingPaperIds.length || chain.missingEvidenceIds.length
				? `<p class="missing">Broken links: ${chain.missingPaperIds.length} paper(s), ${chain.missingEvidenceIds.length} passage(s) no longer resolve.</p>`
				: "";
		return `<section class="chain"><h2>${index + 1}. ${escapeHtml(chain.gap.title)}</h2><div class="stages">${stages}</div><p class="status${chain.completeStages.length === 4 ? "" : " partial"}">${chain.completeStages.length === 4 ? "Fully traced" : `${chain.completeStages.length} of 4 stages linked`} · ${escapeHtml(chain.gap.confidence)}${review ? ` · ${escapeHtml(gapReviewLabel(chain.gap))}` : ""}</p>${broken}<p>${escapeHtml(chain.gap.description)}</p><dl><dt>Next step</dt><dd>${escapeHtml(chain.gap.nextStep)}</dd></dl><h3>Sources</h3>${sources}<h3>Quoted evidence</h3>${evidence}${experiments}</section>`;
	});

	const refs = references
		.map(
			(paper) =>
				`<li id="ref-${escapeHtml(citationKey(paper))}">${escapeHtml(formatReference(paper))}</li>`,
		)
		.join("");
	const title = options.title ?? "Traceability report";
	const date = options.generatedAt.toISOString().slice(0, 10);

	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · Re:Gap · ${date}</title>
<style>${STYLE}</style>
</head>
<body>
<div class="toolbar"><button type="button" onclick="window.print()">Print or save as PDF</button></div>
<main>
<header class="report">
<span class="kicker">Re:Gap · Paper → Evidence → Gap → Experiment</span>
<h1>${escapeHtml(title)}</h1>
<p class="meta">Generated ${date} · ${chains.length} research ${chains.length === 1 ? "question" : "questions"} · ${traced.length} fully traced · ${passages} quoted ${passages === 1 ? "passage" : "passages"} (${checked} source-checked) · ${references.length} ${references.length === 1 ? "reference" : "references"}</p>
<p class="meta">Every link below is a stored record in the workspace, not generated text. Candidate gaps are hypotheses to test, not claims of novelty.</p>
</header>
${sections.join("\n") || "<p>No research questions in this workspace yet.</p>"}
${refs ? `<section class="chain"><h2>References</h2><ol class="refs">${refs}</ol></section>` : ""}
</main>
</body>
</html>`;
}
