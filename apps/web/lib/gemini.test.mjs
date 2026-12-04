import assert from "node:assert/strict";
import test from "node:test";

import {
	DEFAULT_GEMINI_MODEL,
	GeminiError,
	geminiHttpError,
	geminiModel,
	parseGeminiResponse,
} from "./gemini.ts";

const reply = (text, extra = {}) => ({
	candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }],
	modelVersion: "gemini-3.5-flash",
	...extra,
});

test("reads suggestions from a JSON reply", () => {
	const item = {
		title: "T",
		question: "Q",
		rationale: "R",
		nextStep: "N",
		evidenceIds: ["evidence-1"],
	};
	const result = parseGeminiResponse(
		reply(JSON.stringify({ suggestions: [item] })),
	);
	assert.deepEqual(result.suggestions, [item]);
	assert.equal(result.model, "gemini-3.5-flash");
});

test("tolerates fenced JSON and skips thought parts", () => {
	const body = {
		candidates: [
			{
				content: {
					parts: [
						{ text: "thinking...", thought: true },
						{ text: '```json\n{"suggestions": []}\n```' },
					],
				},
			},
		],
	};
	assert.deepEqual(parseGeminiResponse(body).suggestions, []);
});

test("rejects unreadable and blocked replies", () => {
	assert.throws(
		() => parseGeminiResponse(reply("not json")),
		(e) => e instanceof GeminiError && e.kind === "unreadable",
	);
	assert.throws(
		() => parseGeminiResponse(reply('{"other": 1}')),
		(e) => e.kind === "unreadable",
	);
	assert.throws(
		() => parseGeminiResponse({ promptFeedback: { blockReason: "SAFETY" } }),
		(e) => e.kind === "blocked",
	);
	assert.throws(
		() => parseGeminiResponse(null),
		(e) => e.kind === "unreadable",
	);
});

test("maps HTTP failures", () => {
	assert.equal(
		geminiHttpError(400, {
			error: { message: "API key not valid. Please pass a valid API key." },
		}).kind,
		"auth",
	);
	assert.equal(geminiHttpError(403, null).kind, "auth");
	assert.equal(geminiHttpError(429, null).kind, "rate");
	assert.equal(geminiHttpError(500, null).kind, "unavailable");
});

test("model override", () => {
	assert.equal(geminiModel({}), DEFAULT_GEMINI_MODEL);
	assert.equal(
		geminiModel({ GEMINI_MODEL: " gemini-3.1-flash-lite " }),
		"gemini-3.1-flash-lite",
	);
});
