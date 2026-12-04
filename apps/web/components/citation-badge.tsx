import { BadgeCheck, CircleDashed, FileText, Quote } from "lucide-react";
import type { ReactNode } from "react";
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

/** An evidence passage styled as a quotation card with citation badges. */
export function EvidenceCard({
	paper,
	evidence,
	showTitle = false,
	actions,
}: {
	paper: Paper;
	evidence: Evidence;
	showTitle?: boolean;
	actions?: ReactNode;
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
