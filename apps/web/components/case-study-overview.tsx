"use client";

import {
	ArrowRight,
	ArrowUpRight,
	BookOpen,
	FileSearch,
	FileUp,
	FlaskConical,
	FolderSearch,
	LoaderCircle,
	Quote,
	Search,
} from "lucide-react";
import { EvidenceCard } from "@/components/citation-badge";
import {
	buildExperimentSeries,
	ExperimentSeries,
} from "@/components/experiment-series";
import {
	CASE_STUDY_SUMMARY,
	type GapSweep,
	pickExamplePair,
	STEALTHY_SIMILARITY,
	setupSummary,
	summarizeSweep,
} from "@/lib/case-study";
import {
	currentGapReview,
	type Experiment,
	gapReviewLabel,
	predictionFlipped,
} from "@/lib/research-data";
import type { Evidence, Gap, Paper } from "@/lib/research-models";
import { formatEpsilon } from "@/lib/results-import";
import { citationAuthor } from "@/lib/traceability";

const percent = (value: number) => `${(value * 100).toFixed(1)}%`;
const plural = (count: number, noun: string, many = `${noun}s`) =>
	`${count} ${count === 1 ? noun : many}`;

/** First-visit screen: what Re:Gap does, and the case study one click away. */
export function WelcomePanel({
	loading,
	error,
	disabled,
	onOpenCaseStudy,
	onFindPapers,
	onImportBackup,
}: {
	loading: boolean;
	error: string | null;
	disabled: boolean;
	onOpenCaseStudy: () => void;
	onFindPapers: () => void;
	onImportBackup: () => void;
}) {
	const steps = [
		{
			icon: Search,
			title: "Find papers",
			text: "Search OpenAlex and Crossref, or add a paper by hand.",
		},
		{
			icon: Quote,
			title: "Quote the evidence",
			text: "Save exact passages with page numbers, checked against the PDF.",
		},
		{
			icon: FolderSearch,
			title: "Define the gap",
			text: "Link a candidate question to its passages and review it.",
		},
		{
			icon: FlaskConical,
			title: "Test it",
			text: "Plan the experiment and log original vs. perturbed results.",
		},
	];
	return (
		<section className="cs-welcome" aria-labelledby="cs-welcome-title">
			<p className="cs-kicker">Research gap workspace</p>
			<h1 id="cs-welcome-title">
				Find a research gap you can <em>defend</em>.
			</h1>
			<p className="cs-lede">
				Re:Gap keeps papers, quoted evidence, candidate gaps and experiment
				results linked, so every claim can be traced back to the page it came
				from.
			</p>
			<div className="cs-welcome-actions">
				<button
					type="button"
					className="primary-button"
					onClick={onOpenCaseStudy}
					disabled={disabled || loading}
				>
					{loading ? (
						<LoaderCircle size={17} className="cs-spin" aria-hidden="true" />
					) : (
						<BookOpen size={17} aria-hidden="true" />
					)}
					{loading ? "Opening the case study…" : "Open the case study"}
				</button>
				<button
					type="button"
					className="ghost-button"
					onClick={onFindPapers}
					disabled={disabled}
				>
					<Search size={17} aria-hidden="true" /> Find papers
				</button>
				<button
					type="button"
					className="ghost-button"
					onClick={onImportBackup}
					disabled={disabled}
				>
					<FileUp size={17} aria-hidden="true" /> Import backup
				</button>
			</div>
			{error && (
				<p className="cs-error" role="alert">
					{error}
				</p>
			)}
			<button
				type="button"
				className="cs-example"
				onClick={onOpenCaseStudy}
				disabled={disabled || loading}
			>
				<span className="cs-example-label">
					Case study · Visual XAI stability
				</span>
				<strong>{CASE_STUDY_SUMMARY.question}</strong>
				<span className="cs-example-meta">
					ResNet-18 on CIFAR-10 · Grad-CAM · FGSM at ε = 1–8/255 ·{" "}
					{CASE_STUDY_SUMMARY.papers} papers · {CASE_STUDY_SUMMARY.passages}{" "}
					quoted passages · {CASE_STUDY_SUMMARY.gaps} reviewed gap ·{" "}
					{CASE_STUDY_SUMMARY.experiments} experiments ·{" "}
					{CASE_STUDY_SUMMARY.results} logged results
				</span>
				<span className="cs-example-open">
					Open it <ArrowRight size={15} aria-hidden="true" />
				</span>
			</button>
			<ol className="cs-steps">
				{steps.map((step, index) => (
					<li key={step.title}>
						<span className="cs-step-number">0{index + 1}</span>
						<step.icon size={18} aria-hidden="true" />
						<strong>{step.title}</strong>
						<span>{step.text}</span>
					</li>
				))}
			</ol>
		</section>
	);
}

function SweepChart({ sweep }: { sweep: GapSweep }) {
	const rows = sweep.rows;
	const width = 560;
	const height = 250;
	const left = 44;
	const right = 18;
	const top = 18;
	const bottom = 42;
	const plotW = width - left - right;
	const plotH = height - top - bottom;
	// Points sit inset from the plot edges so their value labels never touch the axis labels.
	const inset = 28;
	const x = (index: number) =>
		rows.length === 1
			? left + plotW / 2
			: left + inset + ((plotW - 2 * inset) * index) / (rows.length - 1);
	const y = (value: number) =>
		top + plotH * (1 - Math.max(0, Math.min(1, value)));
	// Each value label goes on the outer side of its point: the higher series
	// labels above, the lower one below, so crossing lines never stack labels.
	const flip = rows.map((row, index) => {
		const similarity = row.summary.meanSimilarity;
		return {
			x: x(index),
			y: y(row.summary.flipRate),
			label: `${Math.round(row.summary.flipRate * 100)}%`,
			above: similarity !== null && row.summary.flipRate > similarity,
		};
	});
	const similar = rows
		.map((row, index) =>
			row.summary.meanSimilarity === null
				? null
				: {
						x: x(index),
						y: y(row.summary.meanSimilarity),
						label: row.summary.meanSimilarity.toFixed(2),
						above: row.summary.meanSimilarity >= row.summary.flipRate,
					},
		)
		.filter((point) => point !== null);
	const line = (points: { x: number; y: number }[]) =>
		points
			.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`)
			.join(" ");
	const description = rows
		.map(
			(row) =>
				`ε ${formatEpsilon(row.epsilon)}: ${percent(row.summary.flipRate)} changed${
					row.summary.meanSimilarity === null
						? ""
						: `, mean ${sweep.similarityMetric ?? "similarity"} ${row.summary.meanSimilarity.toFixed(3)}`
				}`,
		)
		.join("; ");
	return (
		<svg
			className="cs-chart"
			viewBox={`0 0 ${width} ${height}`}
			role="img"
			aria-label={`Logged results by budget. ${description}.`}
		>
			{[0, 0.25, 0.5, 0.75, 1].map((tick) => (
				<g key={tick}>
					<line
						className={tick === 0 ? "cs-axis" : "cs-grid"}
						x1={left}
						x2={width - right}
						y1={y(tick)}
						y2={y(tick)}
					/>
					{tick % 0.5 === 0 && (
						<text
							className="cs-tick"
							x={left - 8}
							y={y(tick) + 4}
							textAnchor="end"
						>
							{tick === 0 ? "0" : tick.toFixed(1)}
						</text>
					)}
				</g>
			))}
			{rows.map((row, index) => (
				<text
					key={row.experiment.id}
					className="cs-tick"
					x={x(index)}
					y={height - bottom + 20}
					textAnchor="middle"
				>
					{formatEpsilon(row.epsilon)}
				</text>
			))}
			<text
				className="cs-tick"
				x={left + plotW / 2}
				y={height - 4}
				textAnchor="middle"
			>
				Perturbation budget ε
			</text>
			{similar.length > 1 && (
				<polyline className="cs-line cs-line--similar" points={line(similar)} />
			)}
			{flip.length > 1 && (
				<polyline className="cs-line cs-line--flip" points={line(flip)} />
			)}
			{similar.map((point) => (
				<g key={`s-${point.x}`}>
					<circle
						className="cs-dot cs-dot--similar"
						cx={point.x}
						cy={point.y}
						r={4.5}
					/>
					<text
						className="cs-value cs-value--similar"
						x={point.x}
						y={point.above ? point.y - 11 : point.y + 20}
						textAnchor="middle"
					>
						{point.label}
					</text>
				</g>
			))}
			{flip.map((point) => (
				<g key={`f-${point.x}`}>
					<circle
						className="cs-dot cs-dot--flip"
						cx={point.x}
						cy={point.y}
						r={4.5}
					/>
					<text
						className="cs-value cs-value--flip"
						x={point.x}
						y={point.above ? point.y - 11 : point.y + 20}
						textAnchor="middle"
					>
						{point.label}
					</text>
				</g>
			))}
		</svg>
	);
}

type Props = {
	gap: Gap;
	papers: Paper[];
	experiments: Experiment[];
	onInspectGap: (id: string) => void;
	onOpenLibrary: () => void;
	onOpenGaps: () => void;
	onOpenExperiments: () => void;
	onShowExperiment: (id: string) => void;
	onFindPapers: () => void;
	onAddPaper: () => void;
	disabled: boolean;
};

/** The overview for a workspace with a research question: its whole chain on one page. */
export function CaseStudyOverview({
	gap,
	papers,
	experiments,
	onInspectGap,
	onOpenLibrary,
	onOpenGaps,
	onOpenExperiments,
	onShowExperiment,
	onFindPapers,
	onAddPaper,
	disabled,
}: Props) {
	const linkedExperiments = experiments.filter(
		(experiment) => experiment.gapId === gap.id,
	);
	const sources = gap.sourceIds
		.map((id) => papers.find((paper) => paper.id === id))
		.filter((paper): paper is Paper => Boolean(paper));
	const evidenceIndex = new Map<string, { paper: Paper; evidence: Evidence }>();
	for (const paper of papers)
		for (const evidence of paper.evidence ?? [])
			evidenceIndex.set(evidence.id, { paper, evidence });
	const linkedEvidence = (gap.evidenceIds ?? [])
		.map((id) => evidenceIndex.get(id))
		.filter((item) => item !== undefined);
	const checked = linkedEvidence.filter(
		(item) => item.evidence.verified,
	).length;
	const kindOrder = { result: 0, claim: 1, method: 2, limitation: 3 } as const;
	const featuredEvidence = [...linkedEvidence]
		.sort((a, b) => kindOrder[a.evidence.kind] - kindOrder[b.evidence.kind])
		.slice(0, 3);
	const review = currentGapReview(gap);
	const reviews = gap.reviews?.length ?? 0;
	const completed = linkedExperiments.filter(
		(experiment) => experiment.status === "complete",
	).length;
	const sweep = summarizeSweep(linkedExperiments);
	const example = pickExamplePair(linkedExperiments);
	const first = sweep.rows[0];
	const last = sweep.rows.at(-1);
	const metric = sweep.similarityMetric ?? "similarity";
	const setup = setupSummary(
		linkedExperiments.find((experiment) => experiment.setup)?.setup,
	);
	const attacks = [...new Set(sweep.rows.map((row) => row.attack))];
	if (attacks.length > 0 && sweep.rows.length > 0)
		setup.push(
			`${attacks.join(" / ")} at ε = ${sweep.rows
				.map((row) => formatEpsilon(row.epsilon))
				.filter((value, index, all) => all.indexOf(value) === index)
				.join(", ")}`,
		);
	const series = buildExperimentSeries(linkedExperiments, () => gap.title);
	const status = review?.decision ?? "open";

	const trace = [
		{
			step: "01",
			label: "Papers",
			value: sources.length,
			detail:
				sources
					.slice(0, 2)
					.map((paper) => `${citationAuthor(paper.authors)} ${paper.year}`)
					.join(" · ") || "None linked yet",
			onClick: onOpenLibrary,
		},
		{
			step: "02",
			label: "Evidence",
			value: linkedEvidence.length,
			detail:
				linkedEvidence.length === 0
					? "No passages linked yet"
					: checked === linkedEvidence.length
						? "all checked against the source"
						: `${checked} checked against the source`,
			onClick: () => onInspectGap(gap.id),
		},
		{
			step: "03",
			label: "Gap",
			value: 1,
			detail:
				reviews === 0
					? "not reviewed yet"
					: `${gapReviewLabel(gap).toLowerCase()} · ${plural(reviews, "review")}`,
			onClick: onOpenGaps,
		},
		{
			step: "04",
			label: "Experiments",
			value: linkedExperiments.length,
			detail:
				linkedExperiments.length === 0
					? "none planned yet"
					: `${completed} completed`,
			onClick: onOpenExperiments,
		},
		{
			step: "05",
			label: "Results",
			value: sweep.samples,
			detail:
				sweep.samples === 0
					? "none logged yet"
					: "original vs. perturbed pairs",
			onClick: onOpenExperiments,
		},
	];

	return (
		<div className="cs-overview">
			<header className="cs-hero">
				<div className="cs-hero-meta">
					<span className="cs-kicker">Research question</span>
					<span className={`cs-status cs-status--${status}`}>
						{gapReviewLabel(gap)}
					</span>
				</div>
				<h1>{gap.title}</h1>
				{setup.length > 0 && (
					<p className="cs-setup">
						{setup.map((part) => (
							<span key={part}>{part}</span>
						))}
					</p>
				)}
				<div className="cs-hero-actions">
					<button
						type="button"
						className="ghost-button"
						onClick={() => onInspectGap(gap.id)}
					>
						<FileSearch size={16} aria-hidden="true" /> Inspect the gap
					</button>
					<button
						type="button"
						className="ghost-button"
						onClick={onFindPapers}
						disabled={disabled}
					>
						<Search size={16} aria-hidden="true" /> Find papers
					</button>
					<button
						type="button"
						className="primary-button"
						onClick={onAddPaper}
						disabled={disabled}
					>
						Add a paper
					</button>
				</div>
			</header>

			<nav
				className="cs-trace"
				aria-label="Traceability from papers to results"
			>
				{trace.map((item) => (
					<button key={item.label} type="button" onClick={item.onClick}>
						<span className="cs-trace-label">
							{item.step} {item.label}
						</span>
						<strong>{item.value}</strong>
						<span className="cs-trace-detail">{item.detail}</span>
					</button>
				))}
			</nav>

			{first && last && (
				<section className="cs-finding" aria-labelledby="cs-finding-title">
					<div className="cs-finding-copy">
						<h2 id="cs-finding-title" className="cs-kicker">
							Key finding
						</h2>
						<p className="cs-finding-text">
							At ε = {formatEpsilon(first.epsilon)}, {first.attack} changed the
							label of{" "}
							<span className="cs-flip">{percent(first.summary.flipRate)}</span>{" "}
							of logged samples
							{first.summary.meanSimilarity !== null ? (
								<>
									, yet their Grad-CAM heatmaps kept a mean {metric} of{" "}
									<span className="cs-similar">
										{first.summary.meanSimilarity.toFixed(2)}
									</span>
								</>
							) : null}
							.
						</p>
						<dl className="cs-stats">
							<div>
								<dt>Logged pairs</dt>
								<dd className="cs-stat-value">{sweep.samples}</dd>
								<dd className="cs-stat-note">
									{plural(sweep.rows.length, "budget")}, original vs. perturbed
								</dd>
							</div>
							{sweep.flippedScored > 0 && (
								<div>
									<dt>Stealthy flips</dt>
									<dd className="cs-stat-value">{sweep.stealthy}</dd>
									<dd className="cs-stat-note">
										label changed, heatmap {metric} ≥ {STEALTHY_SIMILARITY}
									</dd>
								</div>
							)}
							{last !== first && (
								<div>
									<dt>At ε = {formatEpsilon(last.epsilon)}</dt>
									<dd className="cs-stat-value">
										{percent(last.summary.flipRate)}
									</dd>
									<dd className="cs-stat-note">
										labels changed
										{last.summary.meanSimilarity !== null
											? `, ${metric} ${last.summary.meanSimilarity.toFixed(2)}`
											: ""}
									</dd>
								</div>
							)}
						</dl>
					</div>
					{sweep.rows.length > 1 && (
						<figure className="cs-figure">
							<ul className="cs-legend" aria-hidden="true">
								<li className="cs-legend--flip">Prediction changed</li>
								{sweep.rows.some(
									(row) => row.summary.meanSimilarity !== null,
								) && (
									<li className="cs-legend--similar">
										Grad-CAM {metric}, clean vs. perturbed
									</li>
								)}
							</ul>
							<SweepChart sweep={sweep} />
							<figcaption>
								Fig. 1. The label breaks before the explanation changes.
								Computed from the {sweep.samples} samples logged in Re:Gap; each
								experiment's success metric holds its full evaluation set.
							</figcaption>
						</figure>
					)}
				</section>
			)}

			{example && (
				<section className="cs-example-pair" aria-labelledby="cs-pair-title">
					<header className="cs-section-head">
						<h2 id="cs-pair-title">Original vs. perturbed</h2>
						<p>
							{example.result.sampleId} · {example.result.attack} ε ={" "}
							{formatEpsilon(example.result.epsilon)}
							<button
								type="button"
								className="text-action"
								onClick={() => onShowExperiment(example.experiment.id)}
							>
								Open the experiment{" "}
								<ArrowUpRight size={14} aria-hidden="true" />
							</button>
						</p>
					</header>
					<div
						className={`cs-pair ${
							example.result.original.image || example.result.perturbed.image
								? "cs-pair--with-images"
								: ""
						}`}
					>
						{[
							{
								key: "original",
								caption: "(a) Clean input",
								outcome: example.result.original,
								tone: "neutral",
							},
							{
								key: "perturbed",
								caption: `(b) ${example.result.attack}, ε = ${formatEpsilon(example.result.epsilon)}`,
								outcome: example.result.perturbed,
								tone: predictionFlipped(example.result) ? "flip" : "neutral",
							},
						].map((side) => (
							<figure key={side.key} className="cs-pair-side">
								<div className="cs-pair-images">
									{side.outcome.image && (
										// biome-ignore lint/performance/noImgElement: local data URL, no optimisation possible
										<img
											src={side.outcome.image}
											alt={`${side.caption}, as the model sees it`}
										/>
									)}
									{side.outcome.heatmap && (
										// biome-ignore lint/performance/noImgElement: local data URL, no optimisation possible
										<img
											src={side.outcome.heatmap}
											alt={`${side.caption}: Grad-CAM heatmap for ${side.outcome.predictedLabel}`}
										/>
									)}
								</div>
								<figcaption>
									<span>{side.caption}</span>
									<span className="cs-pair-outcome">
										<strong className={`cs-label cs-label--${side.tone}`}>
											{side.outcome.predictedLabel}
										</strong>{" "}
										· {percent(side.outcome.confidence)} confidence
									</span>
								</figcaption>
							</figure>
						))}
						<div className="cs-pair-verdict">
							<span className="cs-kicker">What changed</span>
							<p>
								{predictionFlipped(example.result) ? (
									<>
										The label moved from{" "}
										<strong>{example.result.original.predictedLabel}</strong> to{" "}
										<strong className="cs-flip">
											{example.result.perturbed.predictedLabel}
										</strong>
									</>
								) : (
									<>The label stayed {example.result.original.predictedLabel}</>
								)}
								{example.result.similarity ? (
									<>
										, while the heatmap {example.result.similarity.metric} was{" "}
										<strong className="cs-similar">
											{example.result.similarity.value.toFixed(2)}
										</strong>
										.
									</>
								) : (
									"."
								)}
							</p>
							<p className="cs-pair-note">
								True class: {example.result.trueLabel}
							</p>
						</div>
					</div>
				</section>
			)}

			{series.length > 0 && (
				<ExperimentSeries
					groups={series}
					onOpenExperiment={onShowExperiment}
					onOpenGap={onInspectGap}
				/>
			)}

			{featuredEvidence.length > 0 && (
				<section className="cs-evidence" aria-labelledby="cs-evidence-title">
					<header className="cs-section-head">
						<h2 id="cs-evidence-title">Evidence behind the gap</h2>
						<button
							type="button"
							className="text-action"
							onClick={() => onInspectGap(gap.id)}
						>
							All {plural(linkedEvidence.length, "passage")}{" "}
							<ArrowRight size={14} aria-hidden="true" />
						</button>
					</header>
					<div className="cs-evidence-grid">
						{featuredEvidence.map((item) => (
							<EvidenceCard
								key={item.evidence.id}
								paper={item.paper}
								evidence={item.evidence}
							/>
						))}
					</div>
				</section>
			)}
		</div>
	);
}

/** Records exist but no candidate gap yet: say what the next step is. */
export function NextStepPanel({
	papers,
	passages,
	onOpenLibrary,
	onNewGap,
	onFindPapers,
	disabled,
}: {
	papers: number;
	passages: number;
	onOpenLibrary: () => void;
	onNewGap: () => void;
	onFindPapers: () => void;
	disabled: boolean;
}) {
	return (
		<section
			className="cs-welcome cs-welcome--compact"
			aria-labelledby="cs-next-title"
		>
			<p className="cs-kicker">Overview</p>
			<h1 id="cs-next-title">
				{papers === 0
					? "Start with the papers."
					: passages === 0
						? "Quote the passages that matter."
						: "Turn your evidence into a gap."}
			</h1>
			<p className="cs-lede">
				{plural(papers, "paper")} and {plural(passages, "quoted passage")} so
				far.{" "}
				{papers === 0
					? "Find papers on your topic and import the ones you will read."
					: passages === 0
						? "Open a paper and save the exact passages, with page numbers, that describe what it tested."
						: "Define a candidate gap and link the passages that motivate it."}
			</p>
			<div className="cs-welcome-actions">
				{papers === 0 || passages === 0 ? (
					<>
						<button
							type="button"
							className="primary-button"
							onClick={papers === 0 ? onFindPapers : onOpenLibrary}
							disabled={disabled}
						>
							{papers === 0 ? "Find papers" : "Open the library"}
						</button>
						{papers > 0 && (
							<button
								type="button"
								className="ghost-button"
								onClick={onFindPapers}
								disabled={disabled}
							>
								Find papers
							</button>
						)}
					</>
				) : (
					<button
						type="button"
						className="primary-button"
						onClick={onNewGap}
						disabled={disabled}
					>
						New research gap
					</button>
				)}
			</div>
		</section>
	);
}
