import { keywords } from "./gap-suggestions.ts";
import type { Evidence, Gap, Paper } from "./research-models.ts";

/**
 * AI evidence check: does each quoted passage linked to a gap actually
 * support it? A check is advisory. It never changes the gap or the passage,
 * and the researcher still decides.
 */

export type EvidenceVerdict = "supports" | "weak" | "contradicts";

export type EvidenceCheck = {
	evidenceId: string;
	verdict: EvidenceVerdict;
	/** One or two sentences on why. */
	reason: string;
	/** "ai" when a model judged it, "keywords" for the offline fallback. */
	source: "ai" | "keywords";
	model?: string;
	checkedAt: string;
	/** Hash of the gap wording and the quote the verdict was made for. */
	fingerprint: string;
};

/** One passage as sent to the checker. */
export type CheckPassage = {
	id: string;
	paperTitle: string;
	kind: Evidence["kind"];
	quote: string;
	note: string;
	location: string;
};

export type CheckRequest = {
	gap: { title: string; question: string };
	passages: CheckPassage[];
};

export const MAX_CHECK_PASSAGES = 40;
export const MAX_CHECKS_PER_GAP = 200;
export const verdictLabels: Record<EvidenceVerdict, string> = {
	supports: "Supports",
	weak: "Weak support",
	contradicts: "Contradicts",
};

const VERDICTS = new Set<EvidenceVerdict>(["supports", "weak", "contradicts"]);

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown, max: number): value is string {
	return typeof value === "string" && value.length <= max;
}

/** FNV-1a hash, enough to notice that the gap or the quote changed. */
function hash(input: string): string {
	let value = 0x811c9dc5;
	for (let index = 0; index < input.length; index++) {
		value ^= input.charCodeAt(index);
		value = Math.imul(value, 0x01000193) >>> 0;
	}
	return value.toString(16).padStart(8, "0");
}

export function checkFingerprint(
	gap: Pick<Gap, "title" | "description">,
	evidence: Pick<Evidence, "quote">,
): string {
	return hash(
		`${gap.title.trim()}\n${gap.description.trim()}\n${evidence.quote.trim()}`,
	);
}

export function isEvidenceCheck(value: unknown): value is EvidenceCheck {
	return (
		isRecord(value) &&
		text(value.evidenceId, 150) &&
		value.evidenceId.length > 0 &&
		VERDICTS.has(value.verdict as EvidenceVerdict) &&
		text(value.reason, 600) &&
		(value.source === "ai" || value.source === "keywords") &&
		(value.model === undefined || text(value.model, 120)) &&
		typeof value.checkedAt === "string" &&
		!Number.isNaN(Date.parse(value.checkedAt)) &&
		text(value.fingerprint, 32)
	);
}

export function isEvidenceCheckList(value: unknown): boolean {
	return (
		value === undefined ||
		(Array.isArray(value) &&
			value.length <= MAX_CHECKS_PER_GAP &&
			value.every(isEvidenceCheck))
	);
}

/** The newest check for each passage, from both sides. */
export function mergeEvidenceChecks(
	current: EvidenceCheck[] | undefined,
	incoming: EvidenceCheck[] | undefined,
): EvidenceCheck[] | undefined {
	if (!current?.length && !incoming?.length) return undefined;
	const byId = new Map<string, EvidenceCheck>();
	for (const check of [...(current ?? []), ...(incoming ?? [])]) {
		const existing = byId.get(check.evidenceId);
		if (
			!existing ||
			Date.parse(check.checkedAt) > Date.parse(existing.checkedAt)
		)
			byId.set(check.evidenceId, check);
	}
	return [...byId.values()].slice(-MAX_CHECKS_PER_GAP);
}

export type CheckState =
	| { status: "unchecked" }
	| { status: "stale"; check: EvidenceCheck }
	| { status: "current"; check: EvidenceCheck };

/** The check for one passage, and whether it still matches the wording. */
export function checkState(
	gap: Pick<Gap, "title" | "description" | "evidenceChecks">,
	evidence: Pick<Evidence, "id" | "quote">,
): CheckState {
	const check = gap.evidenceChecks?.find(
		(item) => item.evidenceId === evidence.id,
	);
	if (!check) return { status: "unchecked" };
	return check.fingerprint === checkFingerprint(gap, evidence)
		? { status: "current", check }
		: { status: "stale", check };
}

/** Build the request body for one gap's linked passages. */
export function checkRequest(
	gap: Pick<Gap, "title" | "description" | "evidenceIds" | "sourceIds">,
	papers: Paper[],
): CheckRequest {
	const ids = new Set(gap.evidenceIds ?? []);
	const passages: CheckPassage[] = [];
	for (const paper of papers) {
		if (!gap.sourceIds.includes(paper.id)) continue;
		for (const evidence of paper.evidence ?? []) {
			if (!ids.has(evidence.id)) continue;
			passages.push({
				id: evidence.id,
				paperTitle: paper.title.slice(0, 300),
				kind: evidence.kind,
				quote: evidence.quote.slice(0, 1200),
				note: evidence.note.slice(0, 500),
				location: evidence.location.slice(0, 200),
			});
		}
	}
	return {
		gap: {
			title: gap.title.slice(0, 200),
			question: gap.description.slice(0, 1500),
		},
		passages: passages.slice(0, MAX_CHECK_PASSAGES),
	};
}

export function isCheckRequest(value: unknown): value is CheckRequest {
	if (!isRecord(value) || !isRecord(value.gap)) return false;
	const { gap, passages } = value;
	return (
		text(gap.title, 200) &&
		gap.title.trim().length > 0 &&
		text(gap.question, 1500) &&
		Array.isArray(passages) &&
		passages.length > 0 &&
		passages.length <= MAX_CHECK_PASSAGES &&
		passages.every(
			(item) =>
				isRecord(item) &&
				text(item.id, 150) &&
				item.id.startsWith("evidence-") &&
				text(item.paperTitle, 300) &&
				["claim", "limitation", "method", "result"].includes(
					String(item.kind),
				) &&
				text(item.quote, 1200) &&
				item.quote.trim().length > 0 &&
				text(item.note, 500) &&
				text(item.location, 200),
		)
	);
}

/** Replace raw passage ids in model text with a short excerpt of the quote. */
function withoutIds(reason: string, byId: Map<string, CheckPassage>) {
	return reason.replace(/evidence-[A-Za-z0-9_-]+/g, (id) => {
		const quote = byId.get(id)?.quote.trim();
		if (!quote) return id;
		const words = quote.split(/\s+/);
		return `“${words.slice(0, 6).join(" ")}${words.length > 6 ? "…" : ""}”`;
	});
}

export type RawVerdict = Pick<
	EvidenceCheck,
	"evidenceId" | "verdict" | "reason"
>;

/**
 * Keep only verdicts for passages that were sent, one per passage, with a
 * known verdict. Anything else from the model is dropped.
 */
export function groundVerdicts(
	raw: unknown[],
	passages: CheckPassage[],
): RawVerdict[] {
	const byId = new Map(passages.map((passage) => [passage.id, passage]));
	const seen = new Set<string>();
	const out: RawVerdict[] = [];
	for (const item of raw) {
		if (!isRecord(item)) continue;
		const id = item.evidenceId;
		const verdict = String(item.verdict ?? "").toLowerCase();
		if (typeof id !== "string" || !byId.has(id) || seen.has(id)) continue;
		if (!VERDICTS.has(verdict as EvidenceVerdict)) continue;
		const reason =
			typeof item.reason === "string"
				? withoutIds(item.reason.trim().replace(/\s+/g, " "), byId).slice(
						0,
						500,
					)
				: "";
		seen.add(id);
		out.push({
			evidenceId: id,
			verdict: verdict as EvidenceVerdict,
			reason: reason || "No reason given.",
		});
	}
	return out;
}

// ---- Offline fallback: keyword overlap and contrary cues ----

const CONTRARY_CUE =
	/\b(?:robust (?:to|against)|(?:is|are|was|were|remain(?:s|ed)?) not (?:susceptible|vulnerable|affected|fooled)|no (?:significant |measurable )?(?:effect|evidence|difference|change)|did not (?:change|affect|alter|fool|flip)|does not (?:change|affect|alter)|remain(?:s|ed)? (?:stable|unchanged|consistent|faithful)|contrary to|contradict\w*|refut\w*)\b/i;

/**
 * Judge passages without an AI service. Shared terms between the gap and the
 * quote count as support; a contrary phrase on a related quote is flagged.
 * Much cruder than the AI check, and labelled as such in the UI.
 */
export function checkOffline(request: CheckRequest): RawVerdict[] {
	const gapTerms = new Set(
		keywords(`${request.gap.title} ${request.gap.question}`),
	);
	return request.passages.map((passage) => {
		const terms = keywords(`${passage.quote} ${passage.note}`);
		const shared = terms.filter((term) => gapTerms.has(term));
		const ratio = terms.length ? shared.length / Math.min(terms.length, 10) : 0;
		const listed = shared.slice(0, 4).join(", ");
		const contrary = passage.quote.match(CONTRARY_CUE)?.[0];
		if (contrary && shared.length > 0)
			return {
				evidenceId: passage.id,
				verdict: "contradicts",
				reason: `Shares terms with the gap (${listed}) but says “${contrary}”. Read it closely: it may argue against the gap.`,
			};
		if (shared.length >= 3 || (shared.length >= 2 && ratio >= 0.3))
			return {
				evidenceId: passage.id,
				verdict: "supports",
				reason: `Shares ${shared.length} key terms with the gap (${listed}).`,
			};
		return {
			evidenceId: passage.id,
			verdict: "weak",
			reason: shared.length
				? `Only loosely related: shares ${listed} with the gap.`
				: "Shares no key terms with the gap wording.",
		};
	});
}

/** Turn grounded verdicts into stored checks for this gap's current wording. */
export function toChecks(
	verdicts: RawVerdict[],
	gap: Pick<Gap, "title" | "description">,
	papers: Paper[],
	source: EvidenceCheck["source"],
	model: string | undefined,
	now = new Date().toISOString(),
): EvidenceCheck[] {
	const quotes = new Map(
		papers.flatMap((paper) =>
			(paper.evidence ?? []).map(
				(evidence) => [evidence.id, evidence] as const,
			),
		),
	);
	return verdicts.flatMap((verdict) => {
		const evidence = quotes.get(verdict.evidenceId);
		if (!evidence) return [];
		return [
			{
				...verdict,
				source,
				...(model ? { model: model.slice(0, 120) } : {}),
				checkedAt: now,
				fingerprint: checkFingerprint(gap, evidence),
			},
		];
	});
}

export function verdictCounts(
	gap: Pick<Gap, "title" | "description" | "evidenceChecks">,
	evidence: Pick<Evidence, "id" | "quote">[],
) {
	const counts = { supports: 0, weak: 0, contradicts: 0, unchecked: 0 };
	for (const item of evidence) {
		const state = checkState(gap, item);
		if (state.status === "current") counts[state.check.verdict]++;
		else counts.unchecked++;
	}
	return counts;
}
