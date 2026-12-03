import { searchScholarlyPapers } from "@/lib/scholarly-search";

export async function GET(request: Request) {
	const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
	if (query.length < 3 || query.length > 300 || !/[\p{L}\p{N}]/u.test(query)) {
		return Response.json(
			{ error: "Enter a topic or paper title between 3 and 300 characters." },
			{ status: 400 },
		);
	}
	try {
		const papers = await searchScholarlyPapers(query);
		return Response.json({
			papers,
			provider:
				[
					...new Set(
						papers.map((paper) => paper.provenance?.provider).filter(Boolean),
					),
				].join(", ") || "Scholarly sources",
		});
	} catch (error) {
		const message =
			error instanceof Error &&
			(error.name === "TimeoutError" || error.name === "AbortError")
				? "The scholarly search timed out. Please try again."
				: error instanceof Error
					? error.message
					: "Scholarly search failed. Please try again.";
		return Response.json({ error: message }, { status: 502 });
	}
}
