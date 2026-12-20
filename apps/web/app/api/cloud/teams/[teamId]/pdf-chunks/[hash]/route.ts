import {
	assertSameOrigin,
	cloudConfig,
	errorResponse,
	notConfigured,
	requireUser,
} from "@/lib/cloud/http";
import { putChunk, readChunk } from "@/lib/cloud/pdfs";
import { CloudError, requireMembership } from "@/lib/cloud/service";
import { PDF_CHUNK_BYTES } from "@/lib/shared-pdfs";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ teamId: string; hash: string }> };

export async function GET(_request: Request, { params }: Context) {
	const config = cloudConfig();
	if (!config) return notConfigured();
	try {
		const user = await requireUser(config);
		const { teamId, hash } = await params;
		await requireMembership(config.store, user, teamId);
		const bytes = await readChunk(config.store, teamId, hash);
		return new Response(bytes as Uint8Array<ArrayBuffer>, {
			headers: {
				"Content-Type": "application/octet-stream",
				// Content-addressed, so a chunk never changes.
				"Cache-Control": "private, max-age=31536000, immutable",
			},
		});
	} catch (error) {
		return errorResponse(error);
	}
}

/** Upload one chunk of a PDF as raw bytes. */
export async function PUT(request: Request, { params }: Context) {
	const config = cloudConfig();
	if (!config) return notConfigured();
	try {
		assertSameOrigin(request);
		const user = await requireUser(config);
		const { teamId, hash } = await params;
		await requireMembership(config.store, user, teamId);
		const length = Number(request.headers.get("content-length") ?? "0");
		if (length > PDF_CHUNK_BYTES)
			throw new CloudError("This chunk is too large.", 413);
		const bytes = new Uint8Array(await request.arrayBuffer());
		await putChunk(config.store, teamId, hash, bytes);
		return Response.json({ ok: true });
	} catch (error) {
		return errorResponse(error);
	}
}
