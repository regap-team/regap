"use client";

import {
	ArrowRight,
	BookOpen,
	CheckCircle2,
	FlaskConical,
	FolderSearch,
	Quote,
	TriangleAlert,
} from "lucide-react";
import type { ReactNode } from "react";
import { CitationBadges, VerdictBadge } from "@/components/citation-badge";
import { checkState } from "@/lib/evidence-check";
import { gapReviewLabel } from "@/lib/research-data";
import {
	citationLabel,
	evidenceKindLabels,
	isFullyTraced,
	type TraceChain,
	type TraceStage,
} from "@/lib/traceability";

const stages: {
	id: TraceStage;
	step: string;
	label: string;
	hint: string;
	icon: typeof BookOpen;
}[] = [
	{
		id: "paper",
		step: "01",
		label: "Paper",
		hint: "Source literature",
		icon: BookOpen,
	},
	{
		id: "evidence",
		step: "02",
		label: "Evidence",
		hint: "Exact quoted passage",
		icon: Quote,
	},
	{
		id: "gap",
		step: "03",
		label: "Gap",
		hint: "Candidate question",
		icon: FolderSearch,
	},
	{
		id: "experiment",
		step: "04",
		label: "Experiment",
		hint: "Planned test",
		icon: FlaskConical,
	},
];

const experimentStatusLabels = {
	planned: "Planned",
	"in-progress": "In progress",
	complete: "Completed",
} as const;

function StageCell({
	stage,
	done,
	children,
	empty,
}: {
	stage: (typeof stages)[number];
	done: boolean;
	children: ReactNode;
	empty: string;
}) {
	const Icon = stage.icon;
	return (
		<div
			className={`trace-cell trace-cell--${stage.id} ${done ? "" : "trace-cell--empty"}`}
		>
			<span className="trace-cell-label">
				<Icon size={13} aria-hidden="true" />
				{stage.step} · {stage.label}
			</span>
			{done ? children : <p className="trace-cell-placeholder">{empty}</p>}
		</div>
	);
}

function Connector() {
	return (
		<span className="trace-connector" aria-hidden="true">
			<ArrowRight size={15} />
		</span>
	);
}

export function TraceabilityPipeline({
	chains,
	onSelectPaper,
	onSelectGap,
	onSelectExperiment,
}: {
	chains: TraceChain[];
	onSelectPaper: (id: string) => void;
	onSelectGap: (id: string) => void;
	onSelectExperiment: (id: string) => void;
}) {
	const traced = chains.filter(isFullyTraced).length;
	const passages = chains.reduce(
		(sum, chain) => sum + chain.evidence.length,
		0,
	);
	const verified = chains.reduce(
		(sum, chain) => sum + chain.verifiedEvidenceCount,
		0,
	);
	return (
		<section className="trace-view" aria-label="Traceability pipeline">
			<ol className="trace-legend">
				{stages.map((stage, index) => {
					const Icon = stage.icon;
					return (
						<li
							key={stage.id}
							className={`trace-legend-step trace-legend-step--${stage.id}`}
						>
							<span className="trace-legend-icon">
								<Icon size={17} aria-hidden="true" />
							</span>
							<span>
								<small>STEP {stage.step}</small>
								<strong>{stage.label}</strong>
								<em>{stage.hint}</em>
							</span>
							{index < stages.length - 1 && <Connector />}
						</li>
					);
				})}
			</ol>
			<dl className="trace-summary">
				<div>
					<dt>Candidate gaps</dt>
					<dd>{chains.length}</dd>
				</div>
				<div>
					<dt>Fully traced</dt>
					<dd>
						{traced}
						<small> / {chains.length}</small>
					</dd>
				</div>
				<div>
					<dt>Linked passages</dt>
					<dd>{passages}</dd>
				</div>
				<div>
					<dt>Source-checked</dt>
					<dd>
						{verified}
						<small> / {passages}</small>
					</dd>
				</div>
			</dl>
			{chains.length === 0 && (
				<div className="empty-state">
					<FolderSearch size={26} />
					<h3>No research chains yet</h3>
					<p>
						Create a candidate gap from papers and quoted passages to see its
						trace from source to experiment.
					</p>
				</div>
			)}
			<div className="trace-chains">
				{chains.map((chain) => {
					const complete = isFullyTraced(chain);
					const missing =
						chain.missingPaperIds.length + chain.missingEvidenceIds.length;
					return (
						<article
							key={chain.gap.id}
							className={`trace-chain ${complete ? "trace-chain--complete" : ""}`}
							aria-label={`Trace for ${chain.gap.title}`}
						>
							<header className="trace-chain-head">
								<span
									className={`trace-chain-state ${complete ? "trace-chain-state--complete" : ""}`}
								>
									{complete ? (
										<CheckCircle2 size={14} aria-hidden="true" />
									) : (
										<span className="trace-chain-dots" aria-hidden="true">
											{stages.map((stage) => (
												<i
													key={stage.id}
													data-on={chain.completeStages.includes(stage.id)}
												/>
											))}
										</span>
									)}
									{complete
										? "Fully traced"
										: `${chain.completeStages.length} of 4 stages linked`}
								</span>
								{!chain.gap.id.startsWith("gap-custom-") && (
									<span className="trace-chain-sample">
										Illustrative sample
									</span>
								)}
								{missing > 0 && (
									<span className="trace-chain-warning">
										<TriangleAlert size={13} aria-hidden="true" />
										{missing} stored link{missing === 1 ? "" : "s"} no longer
										resolve
									</span>
								)}
							</header>
							<div className="trace-row">
								<StageCell
									stage={stages[0] as (typeof stages)[number]}
									done={chain.papers.length > 0}
									empty="No source paper linked"
								>
									<ul className="trace-items">
										{chain.papers.map((paper) => (
											<li key={paper.id}>
												<button
													type="button"
													className="trace-item"
													onClick={() => onSelectPaper(paper.id)}
												>
													<span className="trace-item-cite">
														{citationLabel(paper)}
													</span>
													<span className="trace-item-title">
														{paper.title}
													</span>
												</button>
											</li>
										))}
									</ul>
								</StageCell>
								<Connector />
								<StageCell
									stage={stages[1] as (typeof stages)[number]}
									done={chain.evidence.length > 0}
									empty="No quoted passage linked yet"
								>
									<ul className="trace-items">
										{chain.evidence.map(({ evidence, paper }) => (
											<li key={evidence.id}>
												<button
													type="button"
													className="trace-item trace-item--evidence"
													onClick={() => onSelectPaper(paper.id)}
												>
													<span className="trace-item-kind">
														{evidenceKindLabels[evidence.kind]}
													</span>
													<span className="trace-item-quote">
														“{evidence.quote}”
													</span>
												</button>
												<CitationBadges paper={paper} evidence={evidence} />
												<VerdictBadge state={checkState(chain.gap, evidence)} />
											</li>
										))}
									</ul>
								</StageCell>
								<Connector />
								<StageCell
									stage={stages[2] as (typeof stages)[number]}
									done
									empty=""
								>
									<button
										type="button"
										className="trace-item trace-item--gap"
										onClick={() => onSelectGap(chain.gap.id)}
									>
										<span className="trace-item-title">{chain.gap.title}</span>
										<span className="trace-item-meta">
											{gapReviewLabel(chain.gap)}
										</span>
									</button>
								</StageCell>
								<Connector />
								<StageCell
									stage={stages[3] as (typeof stages)[number]}
									done={chain.experiments.length > 0}
									empty="No experiment planned"
								>
									<ul className="trace-items">
										{chain.experiments.map((experiment) => (
											<li key={experiment.id}>
												<button
													type="button"
													className="trace-item"
													onClick={() => onSelectExperiment(experiment.id)}
												>
													<span className="trace-item-title">
														{experiment.title}
													</span>
													<span
														className={`trace-item-status trace-item-status--${experiment.status}`}
													>
														{experimentStatusLabels[experiment.status]}
													</span>
												</button>
											</li>
										))}
									</ul>
								</StageCell>
							</div>
						</article>
					);
				})}
			</div>
		</section>
	);
}

/** Four-step progress strip for one gap, used in the source inspector. */
export function TraceStrip({ chain }: { chain: TraceChain }) {
	const counts: Record<TraceStage, number> = {
		paper: chain.papers.length,
		evidence: chain.evidence.length,
		gap: 1,
		experiment: chain.experiments.length,
	};
	return (
		<ol className="trace-strip" aria-label="Traceability for this gap">
			{stages.map((stage) => {
				const Icon = stage.icon;
				const done = counts[stage.id] > 0;
				return (
					<li
						key={stage.id}
						className={`trace-strip-step ${done ? "trace-strip-step--done" : ""}`}
					>
						<Icon size={15} aria-hidden="true" />
						<strong>{counts[stage.id]}</strong>
						<span>{stage.label}</span>
					</li>
				);
			})}
		</ol>
	);
}
