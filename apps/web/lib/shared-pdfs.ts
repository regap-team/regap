/**
 * Team PDF sharing, the parts used by both the browser and the server.
 *
 * A shared PDF is split into fixed-size chunks so each request stays under the
 * hosting body limit (about 4.5 MB on Vercel). Each chunk is stored under its
 * own SHA-256, which the server checks on upload, so chunks cannot be forged,
 * identical chunks are stored once, and an interrupted upload can resume. A
 * per-team index maps each paper to the manifest of its current PDF.
 */

export const PDF_CHUNK_BYTES = 3_000_000;
/** Largest PDF that is shared with the team (larger ones stay local). */
export const MAX_SHARED_PDF_BYTES = 30_000_000;
/** Total PDF storage per team, so one team cannot fill the database. */
export const MAX_TEAM_PDF_BYTES = 150_000_000;

export const SHA256_PATTERN = /^[0-9a-f]{64}$/;
export const PAPER_ID_PATTERN = /^[\w:.-]{1,200}$/;

export type SharedPdf = {
	paperId: string;
	name: string;
	size: number;
	/** SHA-256 of the whole file, checked by the browser after download. */
	sha256: string;
	/** SHA-256 of each chunk, in order. */
	chunks: string[];
	firstPrintedPage?: number;
	/** When the uploader attached or last changed this PDF in their browser. */
	savedAt: string;
	uploadedBy: string;
	uploadedAt: string;
};

/** Number of chunks a file of `size` bytes is split into. */
export function chunkCount(size: number) {
	return Math.max(1, Math.ceil(size / PDF_CHUNK_BYTES));
}

/** Byte length of chunk `index` of a file of `size` bytes. */
export function chunkLength(size: number, index: number) {
	return Math.min(PDF_CHUNK_BYTES, size - index * PDF_CHUNK_BYTES);
}

export type LocalPdfSummary = {
	paperId: string;
	size: number;
	sha256: string;
	firstPrintedPage?: number;
	savedAt: string;
};

export type PdfSyncPlan = {
	upload: string[];
	download: string[];
	/** Local PDFs the team copy cannot hold, with the reason. */
	skipped: Array<{ paperId: string; reason: string }>;
};

function sameContent(local: LocalPdfSummary, remote: SharedPdf) {
	return (
		local.sha256 === remote.sha256 &&
		(local.firstPrintedPage ?? null) === (remote.firstPrintedPage ?? null)
	);
}

/**
 * Decide which PDFs to send and fetch. Only papers in `paperIds` (the synced
 * workspace) take part. When both sides differ, the copy saved most recently
 * wins; nothing is deleted on either side.
 */
export function planPdfSync(
	local: LocalPdfSummary[],
	remote: SharedPdf[],
	paperIds: Iterable<string>,
): PdfSyncPlan {
	const known = new Set(paperIds);
	const remoteById = new Map(remote.map((pdf) => [pdf.paperId, pdf]));
	const localIds = new Set<string>();
	const plan: PdfSyncPlan = { upload: [], download: [], skipped: [] };
	for (const pdf of local) {
		if (!known.has(pdf.paperId)) continue;
		localIds.add(pdf.paperId);
		const shared = remoteById.get(pdf.paperId);
		if (shared && sameContent(pdf, shared)) continue;
		if (shared && Date.parse(shared.savedAt) >= Date.parse(pdf.savedAt)) {
			plan.download.push(pdf.paperId);
			continue;
		}
		if (pdf.size > MAX_SHARED_PDF_BYTES)
			plan.skipped.push({
				paperId: pdf.paperId,
				reason: `larger than ${MAX_SHARED_PDF_BYTES / 1_000_000} MB`,
			});
		else plan.upload.push(pdf.paperId);
	}
	for (const pdf of remote)
		if (known.has(pdf.paperId) && !localIds.has(pdf.paperId))
			plan.download.push(pdf.paperId);
	return plan;
}
