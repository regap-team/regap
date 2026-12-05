import {
	BadgeCheck,
	CircleCheck,
	CircleDashed,
	CircleMinus,
	CircleX,
	FileText,
	Quote,
} from "lucide-react";
import type { ReactNode } from "react";
import { type CheckState, verdictLabels } from "@/lib/evidence-check";
import type { Evidence, Paper } from "@/lib/research-models";
import { citationAuthor, evidenceKindLabels } from "@/lib/traceability";

/** Compact author · year · location · verification badges for one passage. */
export function CitationBadges({
	paper,
	evidence,
}: {
	paper: Pick<Paper, "authors" | "year">;
	evidence: Pick<Evidence, "location" | "verified">;
}) {
	return (
		<ul className="citation-badges" aria-label="Citation">
			<li
				className="citation-badge citation-badge--author"
				title={paper.authors}
			>
				{citationAuthor(paper.authors)}
			</li>
			<li className="citation-badge citation-badge--year">{paper.year}</li>
			<li
				className="citation-badge citation-badge--location"
				title={evidence.location}
			>
				<FileText size={12} aria-hidden="true" />
				<span className="sr-only">Location: </span>
				{evidence.location}
			</li>
			<li
				className={`citation-badge citation-badge--state ${
					evidence.verified
						? "citation-badge--verified"
						: "citation-badge--pending"
				}`}
			>
				{evidence.verified ? (
					<BadgeCheck size={13} aria-hidden="true" />
				) : (
					<CircleDashed size={13} aria-hidden="true" />
				)}
				{evidence.verified ? "Source-checked" : "Awaiting check"}
			</li>
		</ul>
	);
}

const verdictIcons = {
	supports: CircleCheck,
	weak: CircleMinus,
	contradicts: CircleX,
} as const;

/** Small pill showing the AI verdict for one passage. */
export function VerdictBadge({
	state,
	compact = false,
}: {
	state: CheckState;
	compact?: boolean;
}) {
	if (state.status === "unchecked") return null;
	const { verdict, source } = state.check;
	const Icon = verdictIcons[verdict];
	const stale = state.status === "stale";
	return (
		<span
			className={`verdict-badge verdict-badge--${verdict} ${stale ? "verdict-badge--stale" : ""}`}
			title={
				stale
					? "The gap or quote changed since this check. Run the check again."
					: state.check.reason
			}
		>
			<Icon size={13} aria-hidden="true" />
			{verdictLabels[verdict]}
			{!compact && (
				<small>
					{stale ? "· outdated" : source === "ai" ? "· AI" : "· keywords"}
				</small>
			)}
		</span>
	);
}

/** An evidence passage styled as a quotation card with citation badges. */
export function EvidenceCard({
	paper,
	evidence,
	showTitle = false,
	actions,
	check,
}: {
	paper: Paper;
	evidence: Evidence;
	showTitle?: boolean;
	actions?: ReactNode;
	/** AI evidence-check verdict for the gap being viewed. */
	check?: CheckState;
}) {
	return (
		<article
			data-evidence-id={evidence.id}
			className={`evidence-card evidence-card--${evidence.kind}`}
			aria-label={`${evidenceKindLabels[evidence.kind]} from ${paper.title}`}
		>
			<header className="evidence-card-head">
				<span className="evidence-kind">
					<Quote size={12} aria-hidden="true" />
					{evidenceKindLabels[evidence.kind]}
				</span>
				{showTitle && <span className="evidence-paper">{paper.title}</span>}
			</header>
			<blockquote className="evidence-quote">{evidence.quote}</blockquote>
			<CitationBadges paper={paper} evidence={evidence} />
			{check && check.status !== "unchecked" && (
				<div
					className={`evidence-verdict evidence-verdict--${check.check.verdict}`}
				>
					<VerdictBadge state={check} />
					<p>{check.check.reason}</p>
				</div>
			)}
			{evidence.note && (
				<p className="evidence-note">
					<span>Interpretation</span>
					{evidence.note}
				</p>
			)}
			{actions && <div className="evidence-card-actions">{actions}</div>}
		</article>
	);
}
