import {
	assertSameOrigin,
	cloudConfig,
	errorResponse,
	notConfigured,
	readJson,
	requireUser,
} from "@/lib/cloud/http";
import { joinTeam } from "@/lib/cloud/service";

export async function POST(request: Request) {
	const config = cloudConfig();
	if (!config) return notConfigured();
	try {
		assertSameOrigin(request);
		const user = await requireUser(config);
		const team = await joinTeam(
			config.store,
			user,
			await readJson(request, 10_000),
		);
		return Response.json({ team });
	} catch (error) {
		return errorResponse(error);
	}
}
