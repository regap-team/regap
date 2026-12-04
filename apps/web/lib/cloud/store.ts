/**
 * Key-value storage for team workspaces. Production uses Upstash Redis over
 * its REST API (the free "Upstash for Redis" integration on Vercel sets the
 * variables below). Without them, cloud features report "not configured" and
 * the app keeps working locally. REGAP_DEV_MEMORY_STORE=1 enables an
 * in-process store for local development and tests only.
 */

export interface CloudStore {
	get(key: string): Promise<string | null>;
	set(key: string, value: string): Promise<void>;
	/** Set only if the key does not exist yet. Returns true when it was set. */
	setIfAbsent(key: string, value: string): Promise<boolean>;
	/** Increment a counter that expires `ttlSeconds` after its first increment. */
	incrementWithTtl(key: string, ttlSeconds: number): Promise<number>;
	/**
	 * Replace the value at `dataKey` only when the revision counter at `revKey`
	 * equals `expected`; then increment it. Returns the revision after the call.
	 */
	compareAndSet(
		revKey: string,
		dataKey: string,
		expected: number,
		value: string,
	): Promise<{ ok: boolean; revision: number }>;
}

const CAS_SCRIPT = `
local current = tonumber(redis.call('GET', KEYS[1]) or '0')
if current ~= tonumber(ARGV[1]) then return {0, current} end
redis.call('SET', KEYS[2], ARGV[2])
local next = redis.call('INCR', KEYS[1])
return {1, next}
`;

class UpstashStore implements CloudStore {
	private readonly url: string;
	private readonly token: string;
	constructor(url: string, token: string) {
		this.url = url;
		this.token = token;
	}

	private async command(args: (string | number)[]): Promise<unknown> {
		const response = await fetch(this.url, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${this.token}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify(args),
			cache: "no-store",
			signal: AbortSignal.timeout(10_000),
		});
		const body = (await response.json().catch(() => null)) as {
			result?: unknown;
			error?: string;
		} | null;
		if (!response.ok || !body || body.error)
			throw new Error(
				body?.error ?? `Storage request failed (${response.status}).`,
			);
		return body.result;
	}

	async get(key: string) {
		const result = await this.command(["GET", key]);
		return typeof result === "string" ? result : null;
	}

	async set(key: string, value: string) {
		await this.command(["SET", key, value]);
	}

	async setIfAbsent(key: string, value: string) {
		return (await this.command(["SET", key, value, "NX"])) === "OK";
	}

	async incrementWithTtl(key: string, ttlSeconds: number) {
		const count = Number(await this.command(["INCR", key]));
		if (count === 1) await this.command(["EXPIRE", key, ttlSeconds]);
		return count;
	}

	async compareAndSet(
		revKey: string,
		dataKey: string,
		expected: number,
		value: string,
	) {
		const result = (await this.command([
			"EVAL",
			CAS_SCRIPT,
			2,
			revKey,
			dataKey,
			expected,
			value,
		])) as [number, number];
		return { ok: Number(result[0]) === 1, revision: Number(result[1]) };
	}
}

export class MemoryStore implements CloudStore {
	private readonly values = new Map<string, string>();
	private readonly expiries = new Map<string, number>();

	private alive(key: string) {
		const expiry = this.expiries.get(key);
		if (expiry !== undefined && expiry <= Date.now()) {
			this.values.delete(key);
			this.expiries.delete(key);
		}
		return this.values.get(key) ?? null;
	}

	async get(key: string) {
		return this.alive(key);
	}

	async set(key: string, value: string) {
		this.values.set(key, value);
	}

	async setIfAbsent(key: string, value: string) {
		if (this.alive(key) !== null) return false;
		this.values.set(key, value);
		return true;
	}

	async incrementWithTtl(key: string, ttlSeconds: number) {
		const next = Number(this.alive(key) ?? "0") + 1;
		this.values.set(key, String(next));
		if (next === 1) this.expiries.set(key, Date.now() + ttlSeconds * 1000);
		return next;
	}

	async compareAndSet(
		revKey: string,
		dataKey: string,
		expected: number,
		value: string,
	) {
		const current = Number(this.alive(revKey) ?? "0");
		if (current !== expected) return { ok: false, revision: current };
		this.values.set(dataKey, value);
		this.values.set(revKey, String(current + 1));
		return { ok: true, revision: current + 1 };
	}
}

let devStore: MemoryStore | null = null;

/** The configured store, or null when cloud features are not set up. */
export function getCloudStore(
	env: Record<string, string | undefined> = process.env,
): CloudStore | null {
	const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL;
	const token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
	if (url && token) return new UpstashStore(url, token);
	if (env.REGAP_DEV_MEMORY_STORE === "1" && env.NODE_ENV !== "production") {
		devStore ??= new MemoryStore();
		return devStore;
	}
	return null;
}
