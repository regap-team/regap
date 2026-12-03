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
};
