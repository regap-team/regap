/**
 * Minimal Google Gemini client for gap suggestions. Uses the REST
 * generateContent endpoint directly so no extra SDK is needed. Runs on the
 * server only: the key never reaches the browser.
 */

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash";

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

/** JSON schema the model must follow (Gemini's OpenAPI-style subset). */
export const GEMINI_SUGGESTION_SCHEMA = {
	type: "OBJECT",
	properties: {
		suggestions: {
			type: "ARRAY",
			items: {
				type: "OBJECT",
				properties: {
					title: { type: "STRING" },
					question: { type: "STRING" },
					rationale: { type: "STRING" },
					nextStep: { type: "STRING" },
					evidenceIds: { type: "ARRAY", items: { type: "STRING" } },
				},
				required: ["title", "question", "rationale", "nextStep", "evidenceIds"],
			},
		},
	},
	required: ["suggestions"],
} as const;

export type GeminiErrorKind =
	| "auth"
	| "rate"
	| "blocked"
	| "unreadable"
	| "unavailable";

export class GeminiError extends Error {
	readonly kind: GeminiErrorKind;

	constructor(message: string, kind: GeminiErrorKind) {
		super(message);
		this.name = "GeminiError";
		this.kind = kind;
	}
}

export function geminiModel(env: Record<string, string | undefined>) {
	return env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

/** Map a failed HTTP response from the Gemini API to an error kind. */
export function geminiHttpError(status: number, body: unknown): GeminiError {
	const message =
		typeof body === "object" && body !== null
			? String((body as { error?: { message?: unknown } }).error?.message ?? "")
			: "";
	if (status === 401 || status === 403 || /api key/i.test(message))
		return new GeminiError("The Gemini key on this site is not valid.", "auth");
	if (status === 429)
		return new GeminiError(
			"The free Gemini quota is used up for now. Try again shortly.",
			"rate",
		);
	return new GeminiError(
		"The AI service is unavailable right now.",
		"unavailable",
	);
}

/**
 * Read the suggestions list out of a generateContent response body.
 * Returns the raw items; the caller must still ground them against the
 * saved quotes.
 */
export function parseGeminiResponse(body: unknown): {
	suggestions: unknown[];
	model: string | null;
} {
	const data = (body ?? {}) as {
		candidates?: {
			content?: { parts?: { text?: unknown; thought?: unknown }[] };
			finishReason?: unknown;
		}[];
		promptFeedback?: { blockReason?: unknown };
		modelVersion?: unknown;
	};
	if (data.promptFeedback?.blockReason)
		throw new GeminiError(
			"The AI model declined to suggest gaps for these passages.",
			"blocked",
		);
	const candidate = data.candidates?.[0];
	if (candidate?.finishReason === "SAFETY")
		throw new GeminiError(
			"The AI model declined to suggest gaps for these passages.",
			"blocked",
		);
	const text = (candidate?.content?.parts ?? [])
		.filter((part) => !part.thought && typeof part.text === "string")
		.map((part) => part.text as string)
		.join("")
		.trim()
		// Tolerate a fenced reply even though JSON output is requested.
		.replace(/^```(?:json)?\s*/i, "")
		.replace(/\s*```$/, "");
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		throw new GeminiError(
			"The AI response could not be read. Please try again.",
			"unreadable",
		);
	}
	const suggestions = (parsed as { suggestions?: unknown })?.suggestions;
	if (!Array.isArray(suggestions))
		throw new GeminiError(
			"The AI response could not be read. Please try again.",
			"unreadable",
		);
	return {
		suggestions,
		model: typeof data.modelVersion === "string" ? data.modelVersion : null,
	};
}

export async function suggestWithGemini({
	apiKey,
	model,
	system,
	prompt,
	signal,
}: {
	apiKey: string;
	model: string;
	system: string;
	prompt: string;
	signal?: AbortSignal;
}) {
	let response: Response;
	try {
		response = await fetch(
			`${ENDPOINT}/${encodeURIComponent(model)}:generateContent`,
			{
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"x-goog-api-key": apiKey,
				},
				body: JSON.stringify({
					systemInstruction: { parts: [{ text: system }] },
					contents: [{ role: "user", parts: [{ text: prompt }] }],
					generationConfig: {
						responseMimeType: "application/json",
						responseSchema: GEMINI_SUGGESTION_SCHEMA,
						maxOutputTokens: 16000,
					},
				}),
				signal,
			},
		);
	} catch {
		throw new GeminiError(
			"The AI service is unavailable right now.",
			"unavailable",
		);
	}
	const body = await response.json().catch(() => null);
	if (!response.ok) throw geminiHttpError(response.status, body);
	const result = parseGeminiResponse(body);
	return { suggestions: result.suggestions, model: result.model ?? model };
}
