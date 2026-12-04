"use client";

import {
	BookOpen,
	FlaskConical,
	FolderSearch,
	Globe,
	Quote,
} from "lucide-react";
import type { SearchHit, SearchResults } from "@/lib/workspace-search";

const groups = [
	["papers", "Papers", BookOpen],
	["evidence", "Quoted passages", Quote],
	["gaps", "Research gaps", FolderSearch],
	["experiments", "Experiments", FlaskConical],
] as const;

export function GlobalSearchResults({
	id,
	query,
	results,
	activeIndex,
	onPick,
	onSearchOnline,
}: {
	id: string;
	query: string;
	results: SearchResults;
	activeIndex: number;
	onPick: (hit: SearchHit) => void;
	onSearchOnline: () => void;
}) {
	let index = -1;
	const optionId = (n: number) => `${id}-option-${n}`;
	return (
		<div
			className="search-results"
			id={id}
			role="listbox"
			aria-label={`Results for ${query}`}
		>
			{results.total === 0 && (
				<p className="search-results-empty">
					Nothing in your workspace matches “{query}”.
				</p>
			)}
			{groups.map(([key, label, Icon]) => {
				const hits = results[key];
				if (hits.length === 0) return null;
				return (
					<div key={key} className="search-results-group" role="presentation">
						<span className="search-results-label" role="presentation">
							{label}
						</span>
						{hits.map((hit) => {
							index += 1;
							const n = index;
							return (
								<div
									key={`${hit.kind}:${hit.id}`}
									id={optionId(n)}
									role="option"
									tabIndex={-1}
									aria-selected={activeIndex === n}
									className="search-result"
									onMouseDown={(event) => event.preventDefault()}
									onClick={() => onPick(hit)}
									onKeyDown={(event) => {
										if (event.key === "Enter") onPick(hit);
									}}
								>
									<Icon size={15} aria-hidden="true" />
									<span>
										<strong>
											{hit.kind === "evidence" ? `“${hit.title}”` : hit.title}
										</strong>
										<small>
											{hit.kind === "evidence"
												? `${hit.evidenceKind} · ${hit.detail}`
												: hit.detail}
										</small>
									</span>
								</div>
							);
						})}
					</div>
				);
			})}
			<button
				type="button"
				className="search-results-online"
				onMouseDown={(event) => event.preventDefault()}
				onClick={onSearchOnline}
			>
				<Globe size={15} /> Search OpenAlex and Crossref for “{query}”
				<kbd>Enter</kbd>
			</button>
		</div>
	);
}

/** Flatten grouped results in display order, for keyboard navigation. */
export function flattenResults(results: SearchResults): SearchHit[] {
	return groups.flatMap(([key]) => results[key]);
}
