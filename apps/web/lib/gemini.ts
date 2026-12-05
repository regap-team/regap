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
 * Read the JSON object out of a generateContent response body.
 * `subject` names what was asked for, for the "declined" message.
 */
export function parseGeminiJson(
	body: unknown,
	subject = "suggest gaps for these passages",
): { parsed: unknown; model: string | null } {
	const data = (body ?? {}) as {
		candidates?: {
			content?: { parts?: { text?: unknown; thought?: unknown }[] };
			finishReason?: unknown;
		}[];
		promptFeedback?: { blockReason?: unknown };
		modelVersion?: unknown;
	};
	const declined = `The AI model declined to ${subject}.`;
	if (data.promptFeedback?.blockReason)
		throw new GeminiError(declined, "blocked");
	const candidate = data.candidates?.[0];
	if (candidate?.finishReason === "SAFETY")
		throw new GeminiError(declined, "blocked");
	const text = (candidate?.content?.parts ?? [])
		.filter((part) => !part.thought && typeof part.text === "string")
		.map((part) => part.text as string)
		.join("")
		.trim()
		// Tolerate a fenced reply even though JSON output is requested.
		.replace(/^```(?:json)?\s*/i, "")
		.replace(/\s*```$/, "");
	try {
		return {
			parsed: JSON.parse(text),
			model: typeof data.modelVersion === "string" ? data.modelVersion : null,
		};
	} catch {
		throw new GeminiError(
			"The AI response could not be read. Please try again.",
			"unreadable",
		);
	}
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
	const { parsed, model } = parseGeminiJson(body);
	const suggestions = (parsed as { suggestions?: unknown })?.suggestions;
	if (!Array.isArray(suggestions))
		throw new GeminiError(
			"The AI response could not be read. Please try again.",
			"unreadable",
		);
	return { suggestions, model };
}

/** Call generateContent with a JSON response schema; returns the raw body. */
export async function callGemini({
	apiKey,
	model,
	system,
	prompt,
	schema,
	maxOutputTokens = 16000,
	signal,
}: {
	apiKey: string;
	model: string;
	system: string;
	prompt: string;
	schema: unknown;
	maxOutputTokens?: number;
	signal?: AbortSignal;
}): Promise<unknown> {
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
						responseSchema: schema,
						maxOutputTokens,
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
	return body;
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
	const body = await callGemini({
		apiKey,
		model,
		system,
		prompt,
		schema: GEMINI_SUGGESTION_SCHEMA,
		signal,
	});
	const result = parseGeminiResponse(body);
	return { suggestions: result.suggestions, model: result.model ?? model };
}
