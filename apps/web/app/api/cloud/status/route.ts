import { cloudConfig, currentUser, errorResponse } from "@/lib/cloud/http";
import { listTeams, toPublicUser } from "@/lib/cloud/service";

export const dynamic = "force-dynamic";

export async function GET() {
	const config = cloudConfig();
	if (!config)
		return Response.json({ configured: false, user: null, teams: [] });
	try {
		const user = await currentUser(config);
		return Response.json({
			configured: true,
			user: user ? toPublicUser(user) : null,
			teams: user ? await listTeams(config.store, user.id) : [],
		});
	} catch (error) {
		return errorResponse(error);
	}
}
