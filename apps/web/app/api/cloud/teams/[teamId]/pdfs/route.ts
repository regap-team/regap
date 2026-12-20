import {
	cloudConfig,
	errorResponse,
	notConfigured,
	requireUser,
} from "@/lib/cloud/http";
import { listSharedPdfs } from "@/lib/cloud/pdfs";
import { requireMembership } from "@/lib/cloud/service";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ teamId: string }> };

/** The team's shared PDFs (manifests only, no file data). */
export async function GET(_request: Request, { params }: Context) {
	const config = cloudConfig();
	if (!config) return notConfigured();
	try {
		const user = await requireUser(config);
		const { teamId } = await params;
		await requireMembership(config.store, user, teamId);
		return Response.json({ pdfs: await listSharedPdfs(config.store, teamId) });
	} catch (error) {
		return errorResponse(error);
	}
}
