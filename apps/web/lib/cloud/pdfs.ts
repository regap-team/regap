import { createHash } from "node:crypto";
import {
	chunkCount,
	chunkLength,
	MAX_SHARED_PDF_BYTES,
	MAX_TEAM_PDF_BYTES,
	PAPER_ID_PATTERN,
	PDF_CHUNK_BYTES,
	SHA256_PATTERN,
	type SharedPdf,
} from "../shared-pdfs.ts";
import { CloudError, type User } from "./service.ts";
import type { CloudStore } from "./store.ts";

/** Chunks that were uploaded but never committed expire after a day. */
const PENDING_CHUNK_SECONDS = 24 * 60 * 60;

const keys = {
	index: (teamId: string) => `regap:pdf-index:${teamId}`,
	chunk: (teamId: string, hash: string) => `regap:pdf-chunk:${teamId}:${hash}`,
};

function base64Length(bytes: number) {
	return 4 * Math.ceil(bytes / 3);
}

export function assertPaperId(paperId: string) {
	if (!PAPER_ID_PATTERN.test(paperId))
		throw new CloudError("This paper ID is not valid.", 400);
}

export function assertChunkHash(hash: string) {
	if (!SHA256_PATTERN.test(hash))
		throw new CloudError("This chunk ID is not valid.", 400);
}

function isSharedPdf(value: unknown): value is SharedPdf {
	const pdf = value as SharedPdf | null;
	return (
		!!pdf &&
		typeof pdf.paperId === "string" &&
		typeof pdf.sha256 === "string" &&
		Array.isArray(pdf.chunks) &&
		typeof pdf.size === "number"
	);
}

export async function listSharedPdfs(
	store: CloudStore,
	teamId: string,
): Promise<SharedPdf[]> {
	const index = await store.hgetall(keys.index(teamId));
	const pdfs: SharedPdf[] = [];
	for (const raw of Object.values(index)) {
		try {
			const pdf = JSON.parse(raw) as unknown;
			if (isSharedPdf(pdf)) pdfs.push(pdf);
		} catch {
			// Skip a damaged entry rather than hiding every PDF.
		}
	}
	return pdfs;
}

/**
 * Store one chunk. The chunk is addressed by its SHA-256, which is checked
 * here, so a chunk can only ever hold the bytes its name promises.
 */
export async function putChunk(
	store: CloudStore,
	teamId: string,
	hash: string,
	bytes: Uint8Array,
) {
	assertChunkHash(hash);
	if (bytes.length < 1 || bytes.length > PDF_CHUNK_BYTES)
		throw new CloudError("This chunk has the wrong size.", 413);
	if (createHash("sha256").update(bytes).digest("hex") !== hash)
		throw new CloudError("The chunk does not match its checksum.", 400);
	// Identical bytes are already stored when the key exists.
	await store.setIfAbsentWithTtl(
		keys.chunk(teamId, hash),
		Buffer.from(bytes).toString("base64"),
		PENDING_CHUNK_SECONDS,
	);
}

export async function readChunk(
	store: CloudStore,
	teamId: string,
	hash: string,
): Promise<Uint8Array> {
	assertChunkHash(hash);
	const value = await store.get(keys.chunk(teamId, hash));
	if (value === null)
		throw new CloudError("This part of the PDF is no longer stored.", 404);
	return new Uint8Array(Buffer.from(value, "base64"));
}

function parseManifest(paperId: string, input: Record<string, unknown>) {
	const size = Number(input.size);
	if (!Number.isInteger(size) || size < 1)
		throw new CloudError("The PDF size is missing.", 400);
	if (size > MAX_SHARED_PDF_BYTES)
		throw new CloudError(
			`PDFs over ${MAX_SHARED_PDF_BYTES / 1_000_000} MB stay in your browser.`,
			413,
		);
	const sha256 = typeof input.sha256 === "string" ? input.sha256 : "";
	if (!SHA256_PATTERN.test(sha256))
		throw new CloudError("The PDF checksum is missing.", 400);
	const chunks = Array.isArray(input.chunks) ? input.chunks : [];
	if (
		chunks.length !== chunkCount(size) ||
		!chunks.every(
			(hash) => typeof hash === "string" && SHA256_PATTERN.test(hash),
		)
	)
		throw new CloudError("The PDF chunk list does not match its size.", 400);
	const name =
		typeof input.name === "string" && input.name.trim()
			? input.name.trim().slice(0, 200)
			: "paper.pdf";
	const page = Number(input.firstPrintedPage);
	const savedAt =
		typeof input.savedAt === "string" &&
		!Number.isNaN(Date.parse(input.savedAt))
			? new Date(input.savedAt).toISOString()
			: new Date().toISOString();
	return {
		paperId,
		name,
		size,
		sha256,
		chunks: chunks as string[],
		firstPrintedPage:
			Number.isInteger(page) && page > 0 && page < 100_000 ? page : undefined,
		savedAt,
	};
}

/**
 * Make an uploaded PDF the team's copy for a paper. Returns the chunk indices
 * still missing when the upload is incomplete; the caller sends those and
 * commits again.
 */
export async function commitSharedPdf(
	store: CloudStore,
	user: User,
	teamId: string,
	paperId: string,
	input: Record<string, unknown>,
): Promise<{ ok: true; pdf: SharedPdf } | { ok: false; missing: number[] }> {
	assertPaperId(paperId);
	const manifest = parseManifest(paperId, input);

	const missing: number[] = [];
	for (const [index, hash] of manifest.chunks.entries()) {
		const stored = await store.strlen(keys.chunk(teamId, hash));
		if (stored !== base64Length(chunkLength(manifest.size, index)))
			missing.push(index);
	}
	if (missing.length) return { ok: false, missing };

	const existing = await listSharedPdfs(store, teamId);
	const others = existing.filter((pdf) => pdf.paperId !== paperId);
	const used = others.reduce((total, pdf) => total + pdf.size, 0);
	if (used + manifest.size > MAX_TEAM_PDF_BYTES)
		throw new CloudError(
			`The team's PDF storage is full (${MAX_TEAM_PDF_BYTES / 1_000_000} MB).`,
			413,
		);

	for (const hash of new Set(manifest.chunks))
		await store.persist(keys.chunk(teamId, hash));
	const pdf: SharedPdf = {
		...manifest,
		uploadedBy: user.name,
		uploadedAt: new Date().toISOString(),
	};
	await store.hset(keys.index(teamId), paperId, JSON.stringify(pdf));

	// Free the chunks of the replaced copy that no other PDF uses.
	const previous = existing.find((pdf) => pdf.paperId === paperId);
	if (previous) {
		const inUse = new Set([...others, pdf].flatMap((item) => item.chunks));
		const unused = previous.chunks.filter((hash) => !inUse.has(hash));
		if (unused.length)
			await store.del(...unused.map((hash) => keys.chunk(teamId, hash)));
	}
	return { ok: true, pdf };
}
