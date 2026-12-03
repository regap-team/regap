import { isPaperList } from "./research-data.ts";
import type { Paper } from "./research-models.ts";

/** Bound the whole browser request, including a stalled response body. */
export async function requestPaperSearch(
	query: string,
	options: {
		signal?: AbortSignal;
		fetcher?: typeof fetch;
		timeoutMs?: number;
	} = {},
): Promise<Paper[]> {
	const controller = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let cancel: (() => void) | undefined;
	const canceled = new Promise<never>((_, reject) => {
		cancel = () => {
			controller.abort();
			reject(new DOMException("Search canceled", "AbortError"));
		};
		if (options.signal?.aborted) cancel();
		else options.signal?.addEventListener("abort", cancel, { once: true });
		timer = setTimeout(() => {
			reject(new Error("Paper search took too long. Please try again."));
			controller.abort();
		}, options.timeoutMs ?? 20000);
	});
	const operation = async () => {
		const response = await (options.fetcher ?? fetch)(
			`/api/papers?q=${encodeURIComponent(query.trim())}`,
			{ signal: controller.signal },
		);
		let data: unknown;
		try {
			data = JSON.parse(await response.text());
		} catch {
			throw new Error(
				"The website could not complete paper search. Reload the page and try again.",
			);
		}
		if (!response.ok) {
			const error =
				data && typeof data === "object" && "error" in data ? data.error : null;
			throw new Error(
				typeof error === "string"
					? error
					: "Paper search is temporarily unavailable. Please try again.",
			);
		}
		if (
			!data ||
			typeof data !== "object" ||
			!("papers" in data) ||
			!isPaperList(data.papers)
		)
			throw new Error(
				"Paper search returned incomplete results. Please try again.",
			);
		return data.papers;
	};
	try {
		return await Promise.race([operation(), canceled]);
	} finally {
		clearTimeout(timer);
		if (cancel) options.signal?.removeEventListener("abort", cancel);
	}
}
