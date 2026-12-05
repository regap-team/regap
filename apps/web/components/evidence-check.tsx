"use client";

import { RefreshCw, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { EvidenceCard } from "@/components/citation-badge";
import {
	checkOffline,
	checkRequest,
	checkState,
	type EvidenceCheck,
	type EvidenceVerdict,
	groundVerdicts,
	mergeEvidenceChecks,
	toChecks,
	verdictCounts,
} from "@/lib/evidence-check";
import type { Gap, Paper } from "@/lib/research-models";

type Provider = "gemini" | "anthropic" | null;

/**
 * The gap inspector's evidence list with an "AI evidence check" header.
 * Checks on the user's own gaps are saved on the gap; on illustrative
 * samples they only last until the page is closed.
 */
export function EvidenceCheckPanel({
	gap,
	papers,
	onSave,
}: {
	gap: Gap;
	papers: Paper[];
	/** Persist new checks. Omitted for read-only (sample) gaps. */
	onSave?: (checks: EvidenceCheck[]) => void;
}) {
	const [localChecks, setLocalChecks] = useState<EvidenceCheck[]>([]);
	const [provider, setProvider] = useState<Provider | undefined>(undefined);
	const [loading, setLoading] = useState(false);
	const [notice, setNotice] = useState<string | null>(null);

	useEffect(() => {
		let live = true;
		fetch("/api/ai/evidence-check")
			.then((response) => (response.ok ? response.json() : null))
			.then((body) => {
				if (live)
					setProvider(
						body?.provider === "gemini" || body?.provider === "anthropic"
							? body.provider
							: null,
					);
			})
			.catch(() => live && setProvider(null));
		return () => {
			live = false;
		};
	}, []);

	const effectiveGap: Gap = onSave
		? gap
		: {
				...gap,
				evidenceChecks: mergeEvidenceChecks(gap.evidenceChecks, localChecks),
			};
	const linked = papers
		.filter((paper) => gap.sourceIds.includes(paper.id))
		.flatMap((paper) =>
			(paper.evidence ?? [])
				.filter((evidence) => gap.evidenceIds?.includes(evidence.id))
				.map((evidence) => ({ paper, evidence })),
		);
	const counts = verdictCounts(
		effectiveGap,
		linked.map((item) => item.evidence),
	);
	const checked = linked.length - counts.unchecked;
	const providerName =
		provider === "gemini"
			? "Google Gemini"
			: provider === "anthropic"
				? "Claude"
				: null;

	function store(checks: EvidenceCheck[]) {
		if (onSave) onSave(checks);
		else
			setLocalChecks((previous) => mergeEvidenceChecks(previous, checks) ?? []);
	}

	async function run() {
		const request = checkRequest(gap, papers);
		if (request.passages.length === 0) return;
		setLoading(true);
		setNotice(null);
		const offline = (reason: string | null) => {
			store(
				toChecks(checkOffline(request), gap, papers, "keywords", undefined),
			);
			setNotice(reason);
		};
		try {
			if (!provider) {
				offline(
					"AI is not set up on this site, so passages were matched by keywords only. Treat these verdicts as rough.",
				);
				return;
			}
			const response = await fetch("/api/ai/evidence-check", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"X-Regap-Client": "1",
				},
				body: JSON.stringify(request),
				signal: AbortSignal.timeout(95_000),
			});
			const body = await response.json().catch(() => null);
			if (!response.ok || !Array.isArray(body?.checks))
				throw new Error(
					typeof body?.error === "string"
						? body.error
						: "The AI check is unavailable right now.",
				);
			const verdicts = groundVerdicts(body.checks, request.passages);
			if (verdicts.length === 0)
				throw new Error("The AI returned no usable verdicts.");
			store(
				toChecks(
					verdicts,
					gap,
					papers,
					"ai",
					typeof body.model === "string" ? body.model : undefined,
				),
			);
			if (verdicts.length < request.passages.length)
				setNotice(
					`The AI judged ${verdicts.length} of ${request.passages.length} passages. Run it again for the rest.`,
				);
		} catch (failure) {
			offline(
				`${failure instanceof Error && failure.name !== "TimeoutError" ? failure.message : "The AI check took too long."} Used keyword matching instead.`,
			);
		} finally {
			setLoading(false);
		}
	}

	if (linked.length === 0) return null;

	const total = linked.length;
	const segments: { verdict: EvidenceVerdict | "unchecked"; n: number }[] = [
		{ verdict: "supports", n: counts.supports },
		{ verdict: "weak", n: counts.weak },
		{ verdict: "contradicts", n: counts.contradicts },
		{ verdict: "unchecked", n: counts.unchecked },
	];

	return (
		<section className="evidence-check" aria-label="AI evidence check">
			<header className="evidence-check-head">
				<div>
					<h4>
						<Sparkles size={14} aria-hidden="true" /> Evidence check
					</h4>
					<p>
						{checked === 0
							? `Does each of the ${total} linked passage${total === 1 ? "" : "s"} really support this gap?`
							: `${counts.supports} support · ${counts.weak} weak · ${counts.contradicts} contradict${counts.unchecked ? ` · ${counts.unchecked} unchecked` : ""}`}
					</p>
				</div>
				<button
					type="button"
					className="ghost-button evidence-check-run"
					onClick={run}
					disabled={loading || provider === undefined}
					aria-busy={loading}
				>
					{loading ? (
						<RefreshCw size={14} className="spin" aria-hidden="true" />
					) : checked ? (
						<RefreshCw size={14} aria-hidden="true" />
					) : (
						<Sparkles size={14} aria-hidden="true" />
					)}
					{loading ? "Checking…" : checked ? "Re-check" : "Check with AI"}
				</button>
			</header>
			<div
				className="evidence-check-bar"
				role="img"
				aria-label={`${counts.supports} supporting, ${counts.weak} weak, ${counts.contradicts} contradicting, ${counts.unchecked} unchecked`}
			>
				{segments
					.filter((segment) => segment.n > 0)
					.map((segment) => (
						<span
							key={segment.verdict}
							className={`evidence-check-seg evidence-check-seg--${segment.verdict}`}
							style={{ flexGrow: segment.n }}
						/>
					))}
			</div>
			{notice && <p className="evidence-check-notice">{notice}</p>}
			<p className="evidence-check-foot">
				{providerName
					? `Judged by ${providerName} from the quote alone. Advisory: read each passage before you rely on it.`
					: provider === null
						? "AI is not set up here; the check falls back to keyword matching."
						: " "}
				{!onSave && " Results on sample gaps are not saved."}
			</p>
			{linked.map(({ paper, evidence }) => {
				const state = checkState(effectiveGap, evidence);
				return (
					<EvidenceCard
						key={evidence.id}
						paper={paper}
						evidence={evidence}
						showTitle
						check={state}
					/>
				);
			})}
		</section>
	);
}
