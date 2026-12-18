import {
	assertSameOrigin,
	cloudConfig,
	errorResponse,
	notConfigured,
	readJson,
	requireUser,
} from "@/lib/cloud/http";
import { commitSharedPdf } from "@/lib/cloud/pdfs";
import { requireMembership } from "@/lib/cloud/service";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ teamId: string; paperId: string }> };

/**
 * Commit an uploaded PDF as the team copy for a paper. Responds 409 with the
 * missing chunk indices when some chunks still need to be sent.
 */
export async function PUT(request: Request, { params }: Context) {
	const config = cloudConfig();
	if (!config) return notConfigured();
	try {
		assertSameOrigin(request);
		const user = await requireUser(config);
		const { teamId, paperId } = await params;
		await requireMembership(config.store, user, teamId);
		const result = await commitSharedPdf(
			config.store,
			user,
			teamId,
			paperId,
			await readJson(request, 20_000),
		);
		return Response.json(result, { status: result.ok ? 200 : 409 });
	} catch (error) {
		return errorResponse(error);
	}
}
