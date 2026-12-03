"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { useModalFocus } from "@/hooks/use-modal-focus";
import { isPaperList, paperSourceUrl } from "@/lib/research-data";
import type { Paper } from "@/lib/research-models";
import { findDuplicatePaper } from "@/lib/scholarly-search";

export function PaperSearchDialog({
	papers,
	initialQuery,
	onClose,
	onImport,
}: {
	papers: Paper[];
	initialQuery: string;
	onClose: () => void;
	onImport: (paper: Paper) => string;
}) {
	const [query, setQuery] = useState(initialQuery.slice(0, 300));
	const [results, setResults] = useState<Paper[]>([]);
	const [loading, setLoading] = useState(false);
	const [searched, setSearched] = useState(false);
	const [error, setError] = useState("");
	const [message, setMessage] = useState("");
	const controller = useRef<AbortController | null>(null);
	const modalRef = useModalFocus<HTMLDivElement>(onClose);
	useEffect(() => () => controller.current?.abort(), []);

	async function search(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		controller.current?.abort();
		const request = new AbortController();
		controller.current = request;
		setLoading(true);
		setError("");
		setMessage("");
		setResults([]);
		setSearched(false);
		try {
			const response = await fetch(
				`/api/papers?q=${encodeURIComponent(query.trim())}`,
				{ signal: request.signal },
			);
			const data = await response.json();
			if (!response.ok)
				throw new Error(
					typeof data.error === "string"
						? data.error
						: "Search failed. Try again.",
				);
			if (!isPaperList(data.papers))
				throw new Error(
					"Search returned invalid paper records. Please try again.",
				);
			if (!request.signal.aborted) {
				setResults(data.papers);
				setSearched(true);
			}
		} catch (failure) {
			if (!request.signal.aborted)
				setError(
					failure instanceof Error
						? failure.message
						: "Unable to connect. Please try again.",
				);
		} finally {
			if (!request.signal.aborted) setLoading(false);
		}
	}

	return (
		<div className="modal-backdrop">
			<button
				type="button"
				className="modal-dismiss"
				aria-label="Close paper search backdrop"
				onClick={onClose}
			/>
			<div
				ref={modalRef}
				className="workspace-modal scholarly-modal"
				role="dialog"
				aria-modal="true"
				aria-labelledby="paper-search-title"
				aria-describedby="paper-search-description"
			>
				<div className="modal-head">
					<h2 id="paper-search-title">Find scholarly papers</h2>
					<button
						type="button"
						className="icon-button"
						aria-label="Close paper search"
						onClick={onClose}
					>
						×
					</button>
				</div>
				<p id="paper-search-description" className="modal-intro">
					Search OpenAlex by topic or title. Imported metadata includes source
					and retrieval information. Read the original paper to verify its
					claims.
				</p>
				<form className="workspace-form" onSubmit={search}>
					<label>
						Topic or paper title
						<input
							type="search"
							required
							minLength={3}
							maxLength={300}
							value={query}
							onChange={(event) => setQuery(event.target.value)}
							placeholder="e.g. LLM-assisted path planning"
						/>
					</label>
					<button className="primary-button" type="submit" disabled={loading}>
						{loading ? "Searching…" : "Search scholarly papers"}
					</button>
				</form>
				{error && (
					<p className="research-error" role="alert">
						{error}
					</p>
				)}
				<p className="research-feedback" role="status">
					{message ||
						(loading
							? "Retrieving scholarly metadata…"
							: searched
								? `${results.length} results. Select papers to import into your library.`
								: "")}
				</p>
				{searched && results.length === 0 && (
					<p>No papers found. Try a shorter title or different keywords.</p>
				)}
				<div className="scholarly-results" aria-busy={loading}>
					{results.map((paper) => {
						const duplicate = findDuplicatePaper(paper, papers);
						const source = paperSourceUrl(paper);
						return (
							<article key={paper.id} className="scholarly-result">
								<h3>{paper.title}</h3>
								<p>
									{paper.authors} · {paper.year}
								</p>
								<p>{paper.venue}</p>
								<details>
									<summary>Abstract and source</summary>
									<p>{paper.summary}</p>
									{source && (
										<a href={source} target="_blank" rel="noopener noreferrer">
											Read original source
										</a>
									)}
								</details>
								<button
									type="button"
									className="ghost-button"
									disabled={Boolean(duplicate)}
									onClick={() => setMessage(onImport(paper))}
								>
									{duplicate ? "Already in library" : "Import paper"}
								</button>
							</article>
						);
					})}
				</div>
				<div className="modal-actions">
					<button type="button" className="ghost-button" onClick={onClose}>
						Done
					</button>
				</div>
			</div>
		</div>
	);
}
