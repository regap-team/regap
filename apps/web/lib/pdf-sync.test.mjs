import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import test from "node:test";

import {
	commitSharedPdf,
	listSharedPdfs,
	putChunk,
	readChunk,
} from "./cloud/pdfs.ts";
import { CloudError } from "./cloud/service.ts";
import { MemoryStore } from "./cloud/store.ts";
import { uploadPdf } from "./pdf-sync.ts";
import {
	chunkCount,
	MAX_SHARED_PDF_BYTES,
	PDF_CHUNK_BYTES,
	planPdfSync,
} from "./shared-pdfs.ts";

const user = { id: "user-1", name: "Ada" };
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

function fakePdf(size, seed = 1) {
	const bytes = new Uint8Array(size);
	for (let i = 0; i < size; i += 1) bytes[i] = (i * 31 + seed) % 251;
	return bytes;
}

function manifestOf(bytes, extra = {}) {
	const chunks = [];
	for (let i = 0; i < chunkCount(bytes.length); i += 1)
		chunks.push(
			sha(bytes.subarray(i * PDF_CHUNK_BYTES, (i + 1) * PDF_CHUNK_BYTES)),
		);
	return {
		name: "paper.pdf",
		size: bytes.length,
		sha256: sha(bytes),
		chunks,
		savedAt: "2026-12-01T00:00:00.000Z",
		...extra,
	};
}

/** The browser API, wired straight to the server functions. */
function directApi(store, calls = []) {
	return {
		list: (teamId) => listSharedPdfs(store, teamId),
		putChunk: async (teamId, hash, bytes) => {
			calls.push(hash);
			await putChunk(store, teamId, hash, bytes);
		},
		getChunk: (teamId, hash) => readChunk(store, teamId, hash),
		commit: (teamId, paperId, manifest) =>
			commitSharedPdf(store, user, teamId, paperId, manifest),
	};
}

test("chunks are checked against their checksum and size", async () => {
	const store = new MemoryStore();
	const bytes = fakePdf(1000);
	await putChunk(store, "team-a", sha(bytes), bytes);
	assert.deepEqual(await readChunk(store, "team-a", sha(bytes)), bytes);
	await assert.rejects(
		putChunk(store, "team-a", sha(fakePdf(10)), bytes),
		(error) => error instanceof CloudError && error.status === 400,
	);
	const big = new Uint8Array(PDF_CHUNK_BYTES + 1);
	await assert.rejects(
		putChunk(store, "team-a", sha(big), big),
		(error) => error instanceof CloudError && error.status === 413,
	);
	// Teams cannot read each other's chunks.
	await assert.rejects(readChunk(store, "team-b", sha(bytes)), CloudError);
});

test("commit reports missing chunks, then publishes the manifest", async () => {
	const store = new MemoryStore();
	const bytes = fakePdf(PDF_CHUNK_BYTES * 2 + 500);
	const manifest = manifestOf(bytes, { firstPrintedPage: 101 });
	const first = await commitSharedPdf(
		store,
		user,
		"team-a",
		"paper-1",
		manifest,
	);
	assert.deepEqual(first, { ok: false, missing: [0, 1, 2] });

	await putChunk(
		store,
		"team-a",
		manifest.chunks[1],
		bytes.subarray(PDF_CHUNK_BYTES, 2 * PDF_CHUNK_BYTES),
	);
	const second = await commitSharedPdf(
		store,
		user,
		"team-a",
		"paper-1",
		manifest,
	);
	assert.deepEqual(second, { ok: false, missing: [0, 2] });

	for (const [i, hash] of manifest.chunks.entries())
		await putChunk(
			store,
			"team-a",
			hash,
			bytes.subarray(i * PDF_CHUNK_BYTES, (i + 1) * PDF_CHUNK_BYTES),
		);
	const done = await commitSharedPdf(
		store,
		user,
		"team-a",
		"paper-1",
		manifest,
	);
	assert.equal(done.ok, true);
	assert.equal(done.pdf.uploadedBy, "Ada");
	assert.equal(done.pdf.firstPrintedPage, 101);
	const listed = await listSharedPdfs(store, "team-a");
	assert.equal(listed.length, 1);
	assert.equal(listed[0].sha256, sha(bytes));
	assert.deepEqual(await listSharedPdfs(store, "team-b"), []);
});

test("a manifest that does not match its size is refused", async () => {
	const store = new MemoryStore();
	const manifest = manifestOf(fakePdf(PDF_CHUNK_BYTES + 1));
	await assert.rejects(
		commitSharedPdf(store, user, "team-a", "paper-1", {
			...manifest,
			chunks: manifest.chunks.slice(0, 1),
		}),
		(error) => error instanceof CloudError && error.status === 400,
	);
	await assert.rejects(
		commitSharedPdf(store, user, "team-a", "bad id/../x", manifest),
		(error) => error instanceof CloudError && error.status === 400,
	);
	await assert.rejects(
		commitSharedPdf(store, user, "team-a", "paper-1", {
			...manifest,
			size: MAX_SHARED_PDF_BYTES + 1,
		}),
		(error) => error instanceof CloudError && error.status === 413,
	);
});

test("upload sends each chunk once and resumes from what the team has", async () => {
	const store = new MemoryStore();
	const calls = [];
	const api = directApi(store, calls);
	const bytes = fakePdf(PDF_CHUNK_BYTES + 1234, 7);
	const record = {
		paperId: "paper-1",
		name: "a.pdf",
		size: bytes.length,
		data: new Blob([bytes]),
		savedAt: "2026-12-01T00:00:00.000Z",
	};
	const pdf = await uploadPdf("team-a", record, api);
	assert.equal(pdf.sha256, sha(bytes));
	assert.equal(calls.length, 2);

	// Same file for another paper, or page numbering only: no bytes are sent.
	await uploadPdf("team-a", { ...record, paperId: "paper-2" }, api);
	await uploadPdf("team-a", { ...record, firstPrintedPage: 5 }, api);
	assert.equal(calls.length, 2);

	const parts = await Promise.all(
		pdf.chunks.map((hash) => api.getChunk("team-a", hash)),
	);
	assert.equal(sha(Buffer.concat(parts)), sha(bytes));
});

test("replacing a PDF frees chunks no other paper uses", async () => {
	const store = new MemoryStore();
	const api = directApi(store);
	const shared = fakePdf(1000, 1);
	const record = (paperId, bytes) => ({
		paperId,
		name: "a.pdf",
		size: bytes.length,
		data: new Blob([bytes]),
		savedAt: "2026-12-01T00:00:00.000Z",
	});
	await uploadPdf("team-a", record("paper-1", shared), api);
	await uploadPdf("team-a", record("paper-2", shared), api);
	await uploadPdf("team-a", record("paper-1", fakePdf(800, 2)), api);
	// paper-2 still uses the first file.
	assert.equal((await readChunk(store, "team-a", sha(shared))).length, 1000);
	await uploadPdf("team-a", record("paper-2", fakePdf(900, 3)), api);
	await assert.rejects(readChunk(store, "team-a", sha(shared)), CloudError);
});

test("sync plan: newest copy wins, unknown papers and large files are left out", () => {
	const local = [
		{
			paperId: "only-local",
			size: 10,
			sha256: "a",
			savedAt: "2026-12-01T00:00:00Z",
		},
		{ paperId: "same", size: 10, sha256: "b", savedAt: "2026-12-01T00:00:00Z" },
		{
			paperId: "local-newer",
			size: 10,
			sha256: "c",
			savedAt: "2026-12-05T00:00:00Z",
		},
		{
			paperId: "team-newer",
			size: 10,
			sha256: "d",
			savedAt: "2026-12-01T00:00:00Z",
		},
		{
			paperId: "page-only",
			size: 10,
			sha256: "e",
			firstPrintedPage: 3,
			savedAt: "2026-12-05T00:00:00Z",
		},
		{
			paperId: "huge",
			size: MAX_SHARED_PDF_BYTES + 1,
			sha256: "f",
			savedAt: "2026-12-01T00:00:00Z",
		},
		{
			paperId: "deleted-paper",
			size: 10,
			sha256: "g",
			savedAt: "2026-12-01T00:00:00Z",
		},
	];
	const remote = [
		{ paperId: "same", sha256: "b", savedAt: "2026-12-09T00:00:00Z" },
		{ paperId: "local-newer", sha256: "x", savedAt: "2026-12-02T00:00:00Z" },
		{ paperId: "team-newer", sha256: "y", savedAt: "2026-12-02T00:00:00Z" },
		{ paperId: "page-only", sha256: "e", savedAt: "2026-12-01T00:00:00Z" },
		{ paperId: "only-team", sha256: "z", savedAt: "2026-12-01T00:00:00Z" },
		{
			paperId: "other-workspace",
			sha256: "w",
			savedAt: "2026-12-01T00:00:00Z",
		},
	];
	const plan = planPdfSync(local, remote, [
		"only-local",
		"same",
		"local-newer",
		"team-newer",
		"page-only",
		"huge",
		"only-team",
	]);
	assert.deepEqual(plan.upload, ["only-local", "local-newer", "page-only"]);
	assert.deepEqual(plan.download, ["team-newer", "only-team"]);
	assert.deepEqual(
		plan.skipped.map((item) => item.paperId),
		["huge"],
	);
});
