import {
	assertSameOrigin,
	cloudConfig,
	errorResponse,
	notConfigured,
	readJson,
	startSession,
} from "@/lib/cloud/http";
import { signUp, toPublicUser } from "@/lib/cloud/service";

export async function POST(request: Request) {
	const config = cloudConfig();
	if (!config) return notConfigured();
	try {
		assertSameOrigin(request);
		const user = await signUp(config.store, await readJson(request, 10_000));
		await startSession(config, user);
		return Response.json({ user: toPublicUser(user) }, { status: 201 });
	} catch (error) {
		return errorResponse(error);
	}
}
