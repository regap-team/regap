import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import {
	createSessionToken,
	readSessionToken,
	SESSION_COOKIE,
	SESSION_DAYS,
} from "./auth.ts";
import { CloudError, getUser, type User } from "./service.ts";
import { type CloudStore, getCloudStore } from "./store.ts";

let devSecret: string | null = null;

function sessionSecret(): string | null {
	const configured = process.env.REGAP_SESSION_SECRET;
	if (configured && configured.length >= 32) return configured;
	if (
		process.env.REGAP_DEV_MEMORY_STORE === "1" &&
		process.env.NODE_ENV !== "production"
	) {
		devSecret ??= randomBytes(32).toString("base64url");
		return devSecret;
	}
	return null;
}

export type CloudConfig = { store: CloudStore; secret: string };

/** Storage and session secret, or null when team sync is not set up here. */
export function cloudConfig(): CloudConfig | null {
	const store = getCloudStore();
	const secret = sessionSecret();
	return store && secret ? { store, secret } : null;
}

/** Names of the missing server settings (never their values). */
export function missingCloudSettings(): string[] {
	const missing: string[] = [];
	if (!getCloudStore())
		missing.push("UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN");
	if (!sessionSecret())
		missing.push(
			process.env.REGAP_SESSION_SECRET
				? "REGAP_SESSION_SECRET (must be at least 32 characters)"
				: "REGAP_SESSION_SECRET",
		);
	return missing;
}

export function notConfigured() {
	return Response.json(
		{
			configured: false,
			error:
				"Team sync is not set up on this deployment yet. Your workspace still works in this browser.",
		},
		{ status: 503 },
	);
}

export function errorResponse(error: unknown) {
	if (error instanceof CloudError)
		return Response.json({ error: error.message }, { status: error.status });
	console.error("[regap cloud]", error);
	return Response.json(
		{ error: "The sync service is unavailable. Try again in a moment." },
		{ status: 502 },
	);
}

/**
 * Mutating requests must come from this app: same origin and a JSON body with
 * the app's header, which a cross-site form cannot send.
 */
export function assertSameOrigin(request: Request) {
	const origin = request.headers.get("origin");
	const host =
		request.headers.get("x-forwarded-host") ?? request.headers.get("host");
	if (origin && host && new URL(origin).host !== host)
		throw new CloudError("Cross-site requests are not allowed.", 403);
	if (request.headers.get("x-regap-client") !== "1")
		throw new CloudError("Missing client header.", 400);
}

export async function readJson(request: Request, limit = 4_400_000) {
	const length = Number(request.headers.get("content-length") ?? "0");
	if (length > limit) throw new CloudError("The request is too large.", 413);
	const text = await request.text();
	if (text.length > limit)
		throw new CloudError("The request is too large.", 413);
	try {
		return JSON.parse(text) as Record<string, unknown>;
	} catch {
		throw new CloudError("The request body is not valid JSON.", 400);
	}
}

export async function currentUser(config: CloudConfig): Promise<User | null> {
	const token = (await cookies()).get(SESSION_COOKIE)?.value;
	const userId = readSessionToken(token, config.secret);
	return userId ? getUser(config.store, userId) : null;
}

export async function requireUser(config: CloudConfig): Promise<User> {
	const user = await currentUser(config);
	if (!user) throw new CloudError("Sign in to use team sync.", 401);
	return user;
}

export async function startSession(config: CloudConfig, user: User) {
	(await cookies()).set(
		SESSION_COOKIE,
		createSessionToken(user.id, config.secret),
		{
			httpOnly: true,
			sameSite: "lax",
			secure: process.env.NODE_ENV === "production",
			path: "/",
			maxAge: SESSION_DAYS * 24 * 60 * 60,
		},
	);
}

export async function endSession() {
	(await cookies()).delete(SESSION_COOKIE);
}
