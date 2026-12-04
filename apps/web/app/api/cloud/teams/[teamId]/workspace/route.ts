import {
	assertSameOrigin,
	cloudConfig,
	errorResponse,
	notConfigured,
	readJson,
	requireUser,
} from "@/lib/cloud/http";
import {
	readWorkspace,
	requireMembership,
	writeWorkspace,
} from "@/lib/cloud/service";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ teamId: string }> };

export async function GET(_request: Request, { params }: Context) {
	const config = cloudConfig();
	if (!config) return notConfigured();
	try {
		const user = await requireUser(config);
		const { teamId } = await params;
		await requireMembership(config.store, user, teamId);
		return Response.json({
			workspace: await readWorkspace(config.store, teamId),
		});
	} catch (error) {
		return errorResponse(error);
	}
}

export async function PUT(request: Request, { params }: Context) {
	const config = cloudConfig();
	if (!config) return notConfigured();
	try {
		assertSameOrigin(request);
		const user = await requireUser(config);
		const { teamId } = await params;
		await requireMembership(config.store, user, teamId);
		const result = await writeWorkspace(
			config.store,
			user,
			teamId,
			await readJson(request),
		);
		return Response.json(result, { status: result.ok ? 200 : 409 });
	} catch (error) {
		return errorResponse(error);
	}
}
