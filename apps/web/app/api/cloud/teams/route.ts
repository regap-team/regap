import {
	assertSameOrigin,
	cloudConfig,
	errorResponse,
	notConfigured,
	readJson,
	requireUser,
} from "@/lib/cloud/http";
import { createTeam, listTeams } from "@/lib/cloud/service";

export const dynamic = "force-dynamic";

export async function GET() {
	const config = cloudConfig();
	if (!config) return notConfigured();
	try {
		const user = await requireUser(config);
		return Response.json({ teams: await listTeams(config.store, user.id) });
	} catch (error) {
		return errorResponse(error);
	}
}

export async function POST(request: Request) {
	const config = cloudConfig();
	if (!config) return notConfigured();
	try {
		assertSameOrigin(request);
		const user = await requireUser(config);
		const team = await createTeam(
			config.store,
			user,
			await readJson(request, 10_000),
		);
		return Response.json({ team }, { status: 201 });
	} catch (error) {
		return errorResponse(error);
	}
}
