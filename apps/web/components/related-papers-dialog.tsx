"use client";

import { Network, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useModalFocus } from "@/hooks/use-modal-focus";
import {
	type RelatedPaper,
	type RelatedPapers,
	seedFromPaper,
} from "@/lib/related-papers";
import { isPaperList, paperSourceUrl } from "@/lib/research-data";
import type { Paper } from "@/lib/research-models";
import { findDuplicatePaper } from "@/lib/scholarly-search";

type Tab = "references" | "citedBy" | "similar";

const TABS: Array<{ id: Tab; label: string; empty: string }> = [
	{
		id: "references",
		label: "Cited by this paper",
		empty: "No reference list is available for this paper.",
	},
	{
		id: "citedBy",
		label: "Papers citing it",
		empty: "No citing papers were found yet.",
	},
	{
		id: "similar",
		label: "Similar papers",
		empty: "No similar papers were suggested.",
	},
];

function isRelated(value: unknown): value is RelatedPapers {
	if (!value || typeof value !== "object") return false;
	const data = value as Record<string, unknown>;
	return (
		(data.provider === "OpenAlex" || data.provider === "Crossref") &&
		isPaperList(data.references) &&
		isPaperList(data.citedBy) &&
		isPaperList(data.similar)
	);
}

/**
 * Suggest what to read next by following one paper's citations in both
 * directions, ranked by how often each suggestion is cited.
 */
export function RelatedPapersDialog({
	paper,
	papers,
	onImport,
	onClose,
}: {
	paper: Paper;
	papers: Paper[];
	onImport: (paper: Paper) => string;
	onClose: () => void;
}) {
	const modalRef = useModalFocus<HTMLDivElement>(onClose);
	const [data, setData] = useState<RelatedPapers | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [tab, setTab] = useState<Tab>("references");
	const [message, setMessage] = useState("");

	useEffect(() => {
		const controller = new AbortController();
		const seed = seedFromPaper(paper);
		const params = new URLSearchParams();
		if (seed.openAlexId) params.set("openalex", seed.openAlexId);
		if (seed.doi) params.set("doi", seed.doi);
		if (seed.title) params.set("title", seed.title);
		const timer = setTimeout(() => controller.abort(), 25_000);
		fetch(`/api/papers/related?${params}`, { signal: controller.signal })
			.then(async (response) => {
				const body: unknown = await response.json().catch(() => null);
				if (!response.ok)
					throw new Error(
						body &&
							typeof body === "object" &&
							typeof (body as { error?: unknown }).error === "string"
							? (body as { error: string }).error
							: "Related papers are unavailable right now.",
					);
				if (!isRelated(body))
					throw new Error("The citation service returned incomplete data.");
				setData(body);
				setTab(
					body.references.length
						? "references"
						: body.citedBy.length
							? "citedBy"
							: "similar",
				);
			})
			.catch((failure: unknown) => {
				if (controller.signal.aborted && !(failure instanceof Error)) return;
				setError(
					failure instanceof Error && failure.name !== "AbortError"
						? failure.message
						: "Finding related papers took too long. Please try again.",
				);
			})
			.finally(() => clearTimeout(timer));
		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	}, [paper]);

	const list: RelatedPaper[] = data ? data[tab] : [];

	return (
		<div className="modal-backdrop">
			<button
				type="button"
				className="modal-dismiss"
				aria-label="Close related papers backdrop"
				onClick={onClose}
			/>
			<div
				ref={modalRef}
				className="workspace-modal scholarly-modal"
				role="dialog"
				aria-modal="true"
				aria-labelledby="related-title"
			>
				<div className="modal-head">
					<div>
						<span className="eyebrow">WHAT TO READ NEXT</span>
						<h2 id="related-title">Related papers</h2>
					</div>
					<button
						type="button"
						className="icon-button"
						aria-label="Close related papers"
						onClick={onClose}
					>
						<X size={20} />
					</button>
				</div>
				<p className="modal-intro">
					Following the citations of <strong>{paper.title}</strong>. Suggestions
					are ranked by how often they are cited; import the ones worth reading
					and check them like any other source.
				</p>
				{!data && !error && (
					<p className="research-feedback" role="status">
						<Network size={15} /> Following citations…
					</p>
				)}
				{error && (
					<p className="research-error" role="alert">
						{error}
					</p>
				)}
				{data && (
					<>
						<div
							className="related-tabs"
							role="tablist"
							aria-label="Relation type"
						>
							{TABS.map((item) => (
								<button
									key={item.id}
									type="button"
									role="tab"
									aria-selected={tab === item.id}
									className={tab === item.id ? "is-active" : undefined}
									onClick={() => setTab(item.id)}
								>
									{item.label}{" "}
									<span>
										{item.id === "references"
											? data.referenceCount
											: item.id === "citedBy"
												? data.citedByCount
												: data.similar.length}
									</span>
								</button>
							))}
						</div>
						<p className="research-feedback" role="status">
							{message ||
								`Showing ${list.length} from ${data.provider}${
									tab === "citedBy" && data.citedByCount > list.length
										? `, the most-cited of ${data.citedByCount}`
										: tab === "references" && data.referenceCount > list.length
											? `, the most-cited of ${data.referenceCount} references`
											: ""
								}.`}
						</p>
						{list.length === 0 && (
							<p>{TABS.find((item) => item.id === tab)?.empty}</p>
						)}
						<div className="scholarly-results">
							{list.map((item) => {
								const duplicate = findDuplicatePaper(item, papers);
								const source = paperSourceUrl(item);
								const { citedByCount, ...record } = item;
								return (
									<article key={item.id} className="scholarly-result">
										<h3>{item.title}</h3>
										<p>
											{item.authors} · {item.year}
										</p>
										<p>
											{item.venue}
											{citedByCount !== undefined
												? ` · cited ${citedByCount.toLocaleString()} times`
												: ""}
										</p>
										<details>
											<summary>Abstract and source</summary>
											<p>{item.summary}</p>
											{source && (
												<a
													href={source}
													target="_blank"
													rel="noopener noreferrer"
												>
													Read original source
												</a>
											)}
										</details>
										<button
											type="button"
											className="ghost-button"
											disabled={Boolean(duplicate)}
											onClick={() => setMessage(onImport(record))}
										>
											{duplicate ? "Already in library" : "Import paper"}
										</button>
									</article>
								);
							})}
						</div>
					</>
				)}
				<div className="modal-actions">
					<button type="button" className="ghost-button" onClick={onClose}>
						Done
					</button>
				</div>
			</div>
		</div>
	);
}
