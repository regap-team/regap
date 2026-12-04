import {
	createHmac,
	randomBytes,
	scrypt as scryptCallback,
	timingSafeEqual,
} from "node:crypto";

const KEY_LENGTH = 64;
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function scrypt(password: string, salt: Buffer) {
	return new Promise<Buffer>((resolve, reject) =>
		scryptCallback(password, salt, KEY_LENGTH, SCRYPT, (error, key) =>
			error ? reject(error) : resolve(key),
		),
	);
}

/** "scrypt$<salt>$<hash>", both base64url. */
export async function hashPassword(password: string) {
	const salt = randomBytes(16);
	const key = await scrypt(password, salt);
	return `scrypt$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

export async function verifyPassword(password: string, stored: string) {
	const [scheme, salt, hash] = stored.split("$");
	if (scheme !== "scrypt" || !salt || !hash) return false;
	const expected = Buffer.from(hash, "base64url");
	const actual = await scrypt(password, Buffer.from(salt, "base64url"));
	return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export const SESSION_COOKIE = "regap_session";
export const SESSION_DAYS = 14;

function sign(payload: string, secret: string) {
	return createHmac("sha256", secret).update(payload).digest("base64url");
}

/** A signed, expiring session token: "<userId>.<expiresAt>.<signature>". */
export function createSessionToken(
	userId: string,
	secret: string,
	now = Date.now(),
) {
	const expires = now + SESSION_DAYS * 24 * 60 * 60 * 1000;
	const payload = `${userId}.${expires}`;
	return `${payload}.${sign(payload, secret)}`;
}

export function readSessionToken(
	token: string | undefined,
	secret: string,
	now = Date.now(),
): string | null {
	if (!token) return null;
	const parts = token.split(".");
	if (parts.length !== 3) return null;
	const [userId, expires, signature] = parts as [string, string, string];
	const expected = sign(`${userId}.${expires}`, secret);
	const a = Buffer.from(signature);
	const b = Buffer.from(expected);
	if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
	if (!(Number(expires) > now)) return null;
	return userId;
}

/** A join code teammates can type: 8 characters without look-alikes (0/O, 1/I). */
export function createJoinCode() {
	const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
	const bytes = randomBytes(8);
	let code = "";
	for (const byte of bytes) code += alphabet[byte % alphabet.length];
	return `${code.slice(0, 4)}-${code.slice(4)}`;
}
