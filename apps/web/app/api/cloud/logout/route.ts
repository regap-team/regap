import { assertSameOrigin, endSession, errorResponse } from "@/lib/cloud/http";

export async function POST(request: Request) {
	try {
		assertSameOrigin(request);
		await endSession();
		return Response.json({ ok: true });
	} catch (error) {
		return errorResponse(error);
	}
}
