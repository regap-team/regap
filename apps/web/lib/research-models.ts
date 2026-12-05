import type { EvidenceCheck } from "./evidence-check.ts";
export type Evidence = {
	id: string;
	kind: "claim" | "limitation" | "method" | "result";
	quote: string;
	location: string;
	note: string;
	verified: boolean;
	createdAt: string;
};

export type Paper = {
	id: string;
	title: string;
	authors: string;
	year: number;
	venue: string;
	summary: string;
	limitation: string;
	doi?: string;
	url?: string;
	provenance?: {
		provider: "OpenAlex" | "Crossref";
		sourceId: string;
		retrievedAt: string;
	};
	evidence?: Evidence[];
};

export type GapReview = {
	id: string;
	decision: "retain" | "revise" | "reject";
	query: string;
	rationale: string;
	sourceIds: string[];
	createdAt: string;
};

export type Gap = {
	id: string;
	title: string;
	confidence: "Needs validation" | "Evidence reviewed";
	description: string;
	sourceIds: string[];
	nextStep: string;
	evidenceIds?: string[];
	reviews?: GapReview[];
	updatedAt?: string;
	/** Saved versions of this gap, oldest first (see lib/version-history). */
	history?: GapVersion[];
	/** Team discussion and approvals, oldest first. */
	comments?: GapComment[];
	/** Advisory AI/keyword verdicts on whether each linked passage supports this gap. */
	evidenceChecks?: EvidenceCheck[];
};

/** The editable content of a gap at one point in time. */
export type GapSnapshot = {
	title: string;
	description: string;
	nextStep: string;
	sourceIds: string[];
	evidenceIds: string[];
};

export type GapVersion = {
	id: string;
	savedAt: string;
	author?: string;
	summary: string;
	snapshot: GapSnapshot;
};

export type GapComment = {
	id: string;
	author: string;
	/** "approve" and "request-changes" are review votes; "comment" is discussion. */
	kind: "comment" | "approve" | "request-changes";
	text: string;
	createdAt: string;
};
