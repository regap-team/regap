"use client";

import { CheckCircle2, Sparkles, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useModalFocus } from "@/hooks/use-modal-focus";
import {
	type GapSuggestion,
	groundSuggestions,
	type QuoteInput,
	quotesFromPapers,
	type SuggestionSource,
	suggestGapsOffline,
} from "@/lib/gap-suggestions";
import type { Paper } from "@/lib/research-models";

/**
 * Read the passages saved on the user's papers and propose candidate gaps.
 * Nothing is saved here: each suggestion opens the normal gap form for the
 * user to edit and confirm.
 */
export function GapSuggestionsDialog({
	papers,
	onUse,
	onClose,
}: {
	papers: Paper[];
	onUse: (suggestion: GapSuggestion) => void;
	onClose: () => void;
}) {
	const modalRef = useModalFocus<HTMLDivElement>(onClose);
	const quotes = quotesFromPapers(papers);
	const [aiAvailable, setAiAvailable] = useState<boolean | null>(null);
	const [aiProvider, setAiProvider] = useState<string | null>(null);
	const [loading, setLoading] = useState(false);
	const [suggestions, setSuggestions] = useState<GapSuggestion[] | null>(null);
	const [source, setSource] = useState<SuggestionSource>("keywords");
	const [notice, setNotice] = useState<string | null>(null);
	const [dismissed, setDismissed] = useState<number[]>([]);

	useEffect(() => {
		fetch("/api/ai/gap-suggestions")
			.then((response) => (response.ok ? response.json() : null))
			.then((body) => {
				setAiAvailable(Boolean(body?.configured));
				setAiProvider(
					body?.provider === "gemini"
						? "Google Gemini"
						: body?.provider === "anthropic"
							? "Claude"
							: null,
				);
			})
			.catch(() => setAiAvailable(false));
	}, []);

	function offline(reason: string | null) {
		setSuggestions(suggestGapsOffline(quotes));
		setSource("keywords");
		setNotice(reason);
	}

	async function suggest(useAi: boolean) {
		setDismissed([]);
		if (!useAi) {
			offline(null);
			return;
		}
		setLoading(true);
		setNotice(null);
		try {
			const response = await fetch("/api/ai/gap-suggestions", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"X-Regap-Client": "1",
				},
				body: JSON.stringify({ quotes }),
				signal: AbortSignal.timeout(130_000),
			});
			const body = await response.json().catch(() => null);
			if (!response.ok || !Array.isArray(body?.suggestions))
				throw new Error(
					typeof body?.error === "string"
						? body.error
						: "AI suggestions are unavailable right now.",
				);
			// Check again in the browser: only quotes you saved can be cited.
			setSuggestions(groundSuggestions(body.suggestions, quotes));
			setSource("ai");
		} catch (failure) {
			offline(
				`${failure instanceof Error && failure.name !== "TimeoutError" ? failure.message : "The AI request took too long."} Showing keyword-based suggestions instead.`,
			);
		} finally {
			setLoading(false);
		}
	}

	const byId = new Map<string, QuoteInput>(
		quotes.map((quote) => [quote.id, quote]),
	);
	const visible = (suggestions ?? [])
		.map((suggestion, index) => ({ suggestion, index }))
		.filter(({ index }) => !dismissed.includes(index));

	return (
		<div className="modal-backdrop">
			<button
				type="button"
				className="modal-dismiss"
				aria-label="Close gap suggestions backdrop"
				onClick={onClose}
			/>
			<div
				ref={modalRef}
				className="workspace-modal suggest-modal"
				role="dialog"
				aria-modal="true"
				aria-labelledby="suggest-heading"
			>
				<div className="modal-head">
					<div>
						<span className="eyebrow">FROM YOUR QUOTES</span>
						<h2 id="suggest-heading">Suggest candidate gaps</h2>
					</div>
					<button
						type="button"
						className="icon-button"
						aria-label="Close gap suggestions"
						onClick={onClose}
					>
						<X size={20} />
					</button>
				</div>
				<p className="modal-intro">
					Reads the {quotes.length} passage{quotes.length === 1 ? "" : "s"}{" "}
					saved on your papers and proposes research gaps they point to. Every
					suggestion cites your own quotes. Nothing is saved until you review it
					and create the gap yourself.
				</p>
				{quotes.length === 0 ? (
					<p className="research-error" role="alert">
						Save some passages first: open a paper you imported and use{" "}
						<strong>Add source evidence</strong> or the PDF reader.
					</p>
				) : (
					<div className="suggest-actions">
						<button
							type="button"
							className="primary-button"
							disabled={loading || aiAvailable === false}
							onClick={() => suggest(true)}
							title={
								aiAvailable === false
									? "AI is not set up on this site. Use keyword suggestions, or add a free GEMINI_API_KEY from aistudio.google.com/apikey (see README)."
									: aiProvider
										? `Uses ${aiProvider}. Only your saved quotes are sent.`
										: undefined
							}
						>
							<Sparkles size={16} />{" "}
							{loading ? "Reading your quotes…" : "Suggest with AI"}
						</button>
						<button
							type="button"
							className="ghost-button"
							disabled={loading}
							onClick={() => suggest(false)}
						>
							Suggest offline (keyword matching)
						</button>
					</div>
				)}
				{aiAvailable === false && quotes.length > 0 && (
					<p className="research-help">
						AI suggestions are not set up on this site, so only keyword matching
						is available. It groups limitation passages that share terms across
						papers. To turn on AI for free, add a <code>GEMINI_API_KEY</code>{" "}
						from Google AI Studio on the server (see the README).
					</p>
				)}
				{notice && (
					<p className="research-help" role="status">
						{notice}
					</p>
				)}
				{suggestions && (
					<p className="research-feedback" role="status">
						{visible.length === 0
							? "No suggestions. Save more limitation passages, ideally from several papers, and try again."
							: `${visible.length} suggestion${visible.length === 1 ? "" : "s"} from ${source === "ai" ? (aiProvider ?? "the AI model") : "keyword matching"}. Check each against the quotes before using it.`}
					</p>
				)}
				<div className="suggest-list">
					{visible.map(({ suggestion, index }) => (
						<article
							key={`${index}-${suggestion.title}`}
							className="suggestion"
						>
							<span className="suggestion-source">
								{source === "ai" ? "AI suggestion" : "Keyword match"}
							</span>
							<h3>{suggestion.title}</h3>
							<p>{suggestion.question}</p>
							{suggestion.rationale && (
								<p className="suggestion-rationale">{suggestion.rationale}</p>
							)}
							<ul className="suggestion-quotes">
								{suggestion.evidenceIds.map((id) => {
									const quote = byId.get(id);
									return quote ? (
										<li key={id}>
											<blockquote>“{quote.quote}”</blockquote>
											<span>
												{quote.paperTitle} · {quote.location}
												{quote.verified ? (
													<>
														{" "}
														· <CheckCircle2 size={12} /> source-checked
													</>
												) : (
													" · not yet source-checked"
												)}
											</span>
										</li>
									) : null;
								})}
							</ul>
							<p className="suggestion-next">
								<strong>Next check:</strong> {suggestion.nextStep}
							</p>
							<div className="suggestion-actions">
								<button
									type="button"
									className="primary-button"
									onClick={() => onUse(suggestion)}
								>
									Review and create gap
								</button>
								<button
									type="button"
									className="ghost-button"
									onClick={() =>
										setDismissed((previous) => [...previous, index])
									}
								>
									Dismiss
								</button>
							</div>
						</article>
					))}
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
