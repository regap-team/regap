/**
 * Browser side of team PDF sharing: upload this browser's PDFs to the team
 * and download teammates' PDFs into IndexedDB. See shared-pdfs.ts.
 */

import { listPdfs, loadPdf, type StoredPdf, savePdf } from "./pdf-store.ts";
import {
	chunkCount,
	MAX_SHARED_PDF_BYTES,
	PDF_CHUNK_BYTES,
	planPdfSync,
	type SharedPdf,
} from "./shared-pdfs.ts";

export async function sha256Hex(data: BufferSource) {
	const digest = await crypto.subtle.digest("SHA-256", data);
	return Array.from(new Uint8Array(digest), (byte) =>
		byte.toString(16).padStart(2, "0"),
	).join("");
}

function teamPath(teamId: string) {
	return `/api/cloud/teams/${encodeURIComponent(teamId)}`;
}

async function failure(response: Response) {
	const body = (await response.json().catch(() => ({}))) as { error?: string };
	return new Error(body.error ?? `Request failed (${response.status}).`);
}

export const pdfApi = {
	async list(teamId: string): Promise<SharedPdf[]> {
		const response = await fetch(`${teamPath(teamId)}/pdfs`, {
			credentials: "same-origin",
			cache: "no-store",
		});
		if (!response.ok) throw await failure(response);
		return ((await response.json()) as { pdfs: SharedPdf[] }).pdfs;
	},
	async putChunk(teamId: string, hash: string, bytes: Uint8Array) {
		const response = await fetch(`${teamPath(teamId)}/pdf-chunks/${hash}`, {
			method: "PUT",
			headers: {
				"Content-Type": "application/octet-stream",
				"X-Regap-Client": "1",
			},
			body: bytes as Uint8Array<ArrayBuffer>,
			credentials: "same-origin",
		});
		if (!response.ok) throw await failure(response);
	},
	async getChunk(teamId: string, hash: string): Promise<Uint8Array> {
		const response = await fetch(`${teamPath(teamId)}/pdf-chunks/${hash}`, {
			credentials: "same-origin",
		});
		if (!response.ok) throw await failure(response);
		return new Uint8Array(await response.arrayBuffer());
	},
	async commit(
		teamId: string,
		paperId: string,
		manifest: Omit<SharedPdf, "uploadedBy" | "uploadedAt" | "paperId">,
	): Promise<{ ok: true; pdf: SharedPdf } | { ok: false; missing: number[] }> {
		const response = await fetch(
			`${teamPath(teamId)}/pdfs/${encodeURIComponent(paperId)}`,
			{
				method: "PUT",
				headers: { "Content-Type": "application/json", "X-Regap-Client": "1" },
				body: JSON.stringify(manifest),
				credentials: "same-origin",
			},
		);
		if (!response.ok && response.status !== 409) throw await failure(response);
		return response.json();
	},
};

export type PdfApi = typeof pdfApi;

/** The record's checksum, computed once and cached in IndexedDB. */
async function withChecksum(record: StoredPdf): Promise<StoredPdf> {
	if (record.sha256) return record;
	const sha256 = await sha256Hex(await record.data.arrayBuffer());
	const updated = { ...record, sha256 };
	await savePdf(updated).catch(() => undefined);
	return updated;
}

/** Share one PDF with the team, sending only the chunks the team lacks. */
export async function uploadPdf(
	teamId: string,
	record: StoredPdf,
	api: PdfApi = pdfApi,
): Promise<SharedPdf> {
	if (record.size > MAX_SHARED_PDF_BYTES)
		throw new Error(
			`PDFs over ${MAX_SHARED_PDF_BYTES / 1_000_000} MB stay in this browser.`,
		);
	const bytes = new Uint8Array(await record.data.arrayBuffer());
	const sha256 = record.sha256 ?? (await sha256Hex(bytes));
	const parts: Uint8Array<ArrayBuffer>[] = [];
	for (let index = 0; index < chunkCount(bytes.length); index += 1)
		parts.push(
			bytes.subarray(index * PDF_CHUNK_BYTES, (index + 1) * PDF_CHUNK_BYTES),
		);
	const chunks = await Promise.all(parts.map((part) => sha256Hex(part)));
	const manifest = {
		name: record.name,
		size: bytes.length,
		sha256,
		chunks,
		firstPrintedPage: record.firstPrintedPage,
		savedAt: record.savedAt,
	};
	// Commit first: chunks the team already has (an earlier or interrupted
	// upload, or a teammate's identical file) are not sent again.
	for (let attempt = 0; attempt < 3; attempt += 1) {
		const result = await api.commit(teamId, record.paperId, manifest);
		if (result.ok) return result.pdf;
		for (const index of result.missing) {
			const hash = chunks[index];
			const part = parts[index];
			if (!hash || !part)
				throw new Error(
					"The team asked for a part of the PDF that does not exist.",
				);
			await api.putChunk(teamId, hash, part);
		}
	}
	throw new Error("The PDF upload did not complete. Try syncing again.");
}

/** Save the team's copy of a PDF in this browser, after checking it. */
export async function downloadPdf(
	teamId: string,
	shared: SharedPdf,
	api: PdfApi = pdfApi,
): Promise<StoredPdf> {
	const existing = await loadPdf(shared.paperId).catch(() => undefined);
	let data: Blob;
	if (existing?.sha256 === shared.sha256) {
		// Same file; only the page numbering changed.
		data = existing.data;
	} else {
		const parts: Uint8Array<ArrayBuffer>[] = [];
		for (const hash of shared.chunks)
			parts.push((await api.getChunk(teamId, hash)) as Uint8Array<ArrayBuffer>);
		data = new Blob(parts, { type: "application/pdf" });
		if ((await sha256Hex(await data.arrayBuffer())) !== shared.sha256)
			throw new Error(
				`The team copy of ${shared.name} is damaged. Ask the uploader to attach it again.`,
			);
	}
	const record: StoredPdf = {
		paperId: shared.paperId,
		name: shared.name,
		size: shared.size,
		data,
		firstPrintedPage: shared.firstPrintedPage,
		savedAt: shared.savedAt,
		sha256: shared.sha256,
	};
	await savePdf(record);
	return record;
}

export type PdfSyncReport = {
	uploaded: number;
	downloaded: number;
	skipped: Array<{ paperId: string; reason: string }>;
	failed: Array<{ paperId: string; error: string }>;
};

/**
 * Two-way PDF sync for the papers in the workspace: send PDFs the team does
 * not have (or has an older copy of) and fetch the ones this browser lacks.
 */
export async function syncPdfs(
	teamId: string,
	paperIds: Iterable<string>,
	onProgress?: (done: number, total: number) => void,
	api: PdfApi = pdfApi,
): Promise<PdfSyncReport> {
	const [stored, remote] = await Promise.all([listPdfs(), api.list(teamId)]);
	const local = new Map<string, StoredPdf>();
	for (const record of stored)
		local.set(record.paperId, await withChecksum(record));
	const remoteById = new Map(remote.map((pdf) => [pdf.paperId, pdf]));
	const plan = planPdfSync(
		[...local.values()].map((record) => ({
			paperId: record.paperId,
			size: record.size,
			sha256: record.sha256 ?? "",
			firstPrintedPage: record.firstPrintedPage,
			savedAt: record.savedAt,
		})),
		remote,
		paperIds,
	);
	const report: PdfSyncReport = {
		uploaded: 0,
		downloaded: 0,
		skipped: plan.skipped,
		failed: [],
	};
	const total = plan.upload.length + plan.download.length;
	let done = 0;
	onProgress?.(done, total);
	const step = async (paperId: string, action: () => Promise<unknown>) => {
		try {
			await action();
			return true;
		} catch (cause) {
			report.failed.push({
				paperId,
				error: cause instanceof Error ? cause.message : "Sync failed.",
			});
			return false;
		} finally {
			done += 1;
			onProgress?.(done, total);
		}
	};
	for (const paperId of plan.upload) {
		const record = local.get(paperId);
		if (record && (await step(paperId, () => uploadPdf(teamId, record, api))))
			report.uploaded += 1;
	}
	for (const paperId of plan.download) {
		const shared = remoteById.get(paperId);
		if (shared && (await step(paperId, () => downloadPdf(teamId, shared, api))))
			report.downloaded += 1;
	}
	return report;
}

export function describePdfSync(report: PdfSyncReport) {
	const parts: string[] = [];
	if (report.uploaded)
		parts.push(
			`shared ${report.uploaded} PDF${report.uploaded === 1 ? "" : "s"}`,
		);
	if (report.downloaded)
		parts.push(
			`received ${report.downloaded} PDF${report.downloaded === 1 ? "" : "s"}`,
		);
	const [skipped] = report.skipped;
	if (skipped)
		parts.push(`${report.skipped.length} kept local (${skipped.reason})`);
	const [failed] = report.failed;
	if (failed) parts.push(`${report.failed.length} failed: ${failed.error}`);
	return parts.length ? `PDFs: ${parts.join(", ")}.` : "PDFs are up to date.";
}
