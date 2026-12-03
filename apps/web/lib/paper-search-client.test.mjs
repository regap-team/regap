import assert from "node:assert/strict";
import test from "node:test";
import { requestPaperSearch } from "./paper-search-client.ts";

test("browser search returns validated results and sends the entered query", async () => {
	let requested;
	const result = await requestPaperSearch(" LLM-A path planning ", {
		fetcher: async (url) => {
			requested = url;
			return Response.json({ papers: [] });
		},
	});
	assert.deepEqual(result, []);
	assert.equal(requested, "/api/papers?q=LLM-A%20path%20planning");
});

test("a stalled request and stalled response body both reach a client deadline", async () => {
	await assert.rejects(
		requestPaperSearch("planning", {
			timeoutMs: 5,
			fetcher: () => new Promise(() => {}),
		}),
		/took too long/,
	);
	await assert.rejects(
		requestPaperSearch("planning", {
			timeoutMs: 5,
			fetcher: async () => ({ ok: true, text: () => new Promise(() => {}) }),
		}),
		/took too long/,
	);
});

test("deployment HTML errors and malformed results have actionable feedback", async () => {
	await assert.rejects(
		requestPaperSearch("planning", {
			fetcher: async () =>
				new Response("<html>Deployment unavailable</html>", { status: 504 }),
		}),
		/Reload the page/,
	);
	await assert.rejects(
		requestPaperSearch("planning", {
			fetcher: async () =>
				Response.json(
					{ error: "Search provider limit reached" },
					{ status: 502 },
				),
		}),
		/provider limit/,
	);
	await assert.rejects(
		requestPaperSearch("planning", {
			fetcher: async () => Response.json({ papers: [{ invalid: true }] }),
		}),
		/incomplete results/,
	);
});

test("closing search cancels pending requests separately from deadline failures", async () => {
	const controller = new AbortController();
	const pending = requestPaperSearch("planning", {
		signal: controller.signal,
		fetcher: () => new Promise(() => {}),
	});
	controller.abort();
	await assert.rejects(pending, { name: "AbortError" });
});
