"use client";

import { type FormEvent, useState } from "react";
import { isUserPaper } from "@/lib/research-data";
import type { Gap, GapReview, Paper } from "@/lib/research-models";

const labels = {
	retain: "Retained for investigation",
	revise: "Revision required",
	reject: "Rejected after review",
};

export function GapReviewPanel({
	gap,
	papers,
	onSave,
	onSearch,
}: {
	gap: Gap;
	papers: Paper[];
	onSave: (review: GapReview) => void;
	onSearch: (query: string) => void;
}) {
	const [query, setQuery] = useState(gap.title.slice(0, 300));
	const [decision, setDecision] = useState<GapReview["decision"]>("retain");
	const [rationale, setRationale] = useState("");
	const [sources, setSources] = useState<string[]>(
		gap.sourceIds.filter((id) =>
			papers.some((paper) => paper.id === id && isUserPaper(paper)),
		),
	);
	const [error, setError] = useState("");
	const realPapers = papers.filter(isUserPaper);
	function save(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!sources.length) {
			setError("Select at least one paper you reviewed.");
			return;
		}
		if (
			!sources.some((id) =>
				papers
					.find((paper) => paper.id === id)
					?.evidence?.some((evidence) => evidence.verified),
			)
		) {
			setError(
				"Record at least one source-checked passage on a reviewed paper before saving a decision.",
			);
			return;
		}
		if (!query.trim() || !rationale.trim()) return;
		onSave({
			id: `review-${crypto.randomUUID()}`,
			decision,
			query: query.trim(),
			rationale: rationale.trim(),
			sourceIds: sources,
			createdAt: new Date().toISOString(),
		});
		setRationale("");
		setError("");
	}
	return (
		<section className="research-panel" aria-label="Research gap review">
			<h4>Challenge and review</h4>
			<p className="research-help">
				Look for prior answers, contradictions and alternative explanations.
				Retaining a question does not prove novelty.
			</p>
			{(gap.reviews ?? [])
				.slice()
				.reverse()
				.map((review) => (
					<article className="evidence-record" key={review.id}>
						<strong>{labels[review.decision]}</strong>
						<p>{review.rationale}</p>
						<p>Search: {review.query}</p>
						<p>
							Reviewed:{" "}
							{review.sourceIds
								.map(
									(id) =>
										papers.find((paper) => paper.id === id)?.title ??
										"Missing source",
								)
								.join("; ")}
						</p>
						<time dateTime={review.createdAt}>
							{new Date(review.createdAt).toLocaleDateString()}
						</time>
					</article>
				))}
			{(gap.reviews?.length ?? 0) < 100 && (
				<form className="workspace-form research-form" onSubmit={save}>
					<label>
						Related-work search query
						<input
							required
							minLength={3}
							maxLength={300}
							value={query}
							onChange={(event) => setQuery(event.target.value)}
						/>
					</label>
					<button
						className="ghost-button"
						type="button"
						onClick={() => onSearch(query)}
					>
						Search related work
					</button>
					<fieldset className="research-source-picker">
						<legend>Papers reviewed, including counter-evidence</legend>
						{realPapers.length === 0 && <p>Import or add real papers first.</p>}
						{realPapers.map((paper) => (
							<label className="research-check" key={paper.id}>
								<input
									type="checkbox"
									checked={sources.includes(paper.id)}
									onChange={(event) =>
										setSources((previous) =>
											event.target.checked
												? [...previous, paper.id]
												: previous.filter((id) => id !== paper.id),
										)
									}
								/>
								<span>{paper.title}</span>
							</label>
						))}
					</fieldset>
					<label>
						Review decision
						<select
							value={decision}
							onChange={(event) =>
								setDecision(event.target.value as GapReview["decision"])
							}
						>
							<option value="retain">Retain for investigation</option>
							<option value="revise">Needs revision</option>
							<option value="reject">Reject candidate</option>
						</select>
					</label>
					<label>
						Reasoning and remaining uncertainty
						<textarea
							required
							maxLength={3000}
							rows={4}
							value={rationale}
							onChange={(event) => setRationale(event.target.value)}
							placeholder="Which passages support or challenge this question? What remains unchecked?"
						/>
					</label>
					{error && (
						<p className="research-error" role="alert">
							{error}
						</p>
					)}
					<button className="primary-button" type="submit">
						Save review decision
					</button>
				</form>
			)}
		</section>
	);
}
