import { findRelatedPapers } from "@/lib/related-papers";

export async function GET(request: Request) {
	const params = new URL(request.url).searchParams;
	const openAlexId = params.get("openalex")?.trim() || undefined;
	const doi = params.get("doi")?.trim() || undefined;
	const title = params.get("title")?.trim() || undefined;
	if (
		(openAlexId && !/^W\d{1,15}$/.test(openAlexId)) ||
		(doi && !/^10\.\d{4,9}\/\S{1,280}$/i.test(doi)) ||
		(title && title.length > 300) ||
		(!openAlexId && !doi && !title)
	)
		return Response.json(
			{ error: "Give an OpenAlex ID, a DOI or a title." },
			{ status: 400 },
		);
	try {
		return Response.json(await findRelatedPapers({ openAlexId, doi, title }));
	} catch (error) {
		return Response.json(
			{
				error:
					error instanceof Error &&
					(error.name === "TimeoutError" || error.name === "AbortError")
						? "Finding related papers timed out. Please try again."
						: error instanceof Error
							? error.message
							: "Related papers are unavailable right now.",
			},
			{ status: 502 },
		);
	}
}
