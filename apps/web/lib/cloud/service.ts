import { randomUUID } from "node:crypto";
import { demoGaps, demoPapers } from "../demo-data.ts";
import { parseWorkspaceExport } from "../research-data.ts";
import type { WorkspaceRecords } from "../workspace-merge.ts";
import { createJoinCode, hashPassword, verifyPassword } from "./auth.ts";
import type { CloudStore } from "./store.ts";

/** An error whose message is safe to show to the user, with an HTTP status. */
export class CloudError extends Error {
	readonly status: number;
	constructor(message: string, status: number) {
		super(message);
		this.status = status;
	}
}

export type User = {
	id: string;
	email: string;
	name: string;
	passwordHash: string;
	createdAt: string;
};

export type PublicUser = Pick<User, "id" | "email" | "name">;

export type Team = {
	id: string;
	name: string;
	joinCode: string;
	ownerId: string;
	members: Array<{ id: string; name: string }>;
	createdAt: string;
};

export type TeamWorkspace = {
	revision: number;
	updatedAt: string | null;
	updatedBy: string | null;
	data: WorkspaceRecords;
};

const EMPTY: WorkspaceRecords = {
	customPapers: [],
	customGaps: [],
	savedGapIds: [],
	experiments: [],
};

export const MAX_WORKSPACE_BYTES = 4_000_000;
const MAX_TEAMS_PER_USER = 20;
const MAX_MEMBERS = 50;

const keys = {
	user: (email: string) => `regap:user:${email}`,
	userById: (id: string) => `regap:user-id:${id}`,
	userTeams: (id: string) => `regap:user-teams:${id}`,
	team: (id: string) => `regap:team:${id}`,
	teamCode: (code: string) => `regap:team-code:${code}`,
	workspace: (id: string) => `regap:workspace:${id}`,
	workspaceRev: (id: string) => `regap:workspace-rev:${id}`,
	attempts: (email: string) => `regap:login-attempts:${email}`,
};

function normalizeEmail(email: unknown) {
	if (typeof email !== "string") return null;
	const value = email.trim().toLowerCase();
	return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
		? value
		: null;
}

function parse<T>(raw: string | null): T | null {
	if (!raw) return null;
	try {
		return JSON.parse(raw) as T;
	} catch {
		return null;
	}
}

export function toPublicUser(user: User): PublicUser {
	return { id: user.id, email: user.email, name: user.name };
}

export async function signUp(
	store: CloudStore,
	input: { email?: unknown; name?: unknown; password?: unknown },
): Promise<User> {
	const email = normalizeEmail(input.email);
	if (!email) throw new CloudError("Enter a valid email address.", 400);
	const name = typeof input.name === "string" ? input.name.trim() : "";
	if (name.length < 1 || name.length > 80)
		throw new CloudError("Enter your name (up to 80 characters).", 400);
	const password = typeof input.password === "string" ? input.password : "";
	if (password.length < 8 || password.length > 200)
		throw new CloudError("Use a password of at least 8 characters.", 400);
	const user: User = {
		id: `user-${randomUUID()}`,
		email,
		name,
		passwordHash: await hashPassword(password),
		createdAt: new Date().toISOString(),
	};
	if (!(await store.setIfAbsent(keys.user(email), JSON.stringify(user))))
		throw new CloudError("An account with this email already exists.", 409);
	await store.set(keys.userById(user.id), email);
	return user;
}

export async function logIn(
	store: CloudStore,
	input: { email?: unknown; password?: unknown },
): Promise<User> {
	const email = normalizeEmail(input.email);
	const password = typeof input.password === "string" ? input.password : "";
	if (!email || !password)
		throw new CloudError("Enter your email and password.", 400);
	if ((await store.incrementWithTtl(keys.attempts(email), 15 * 60)) > 10)
		throw new CloudError(
			"Too many sign-in attempts. Wait 15 minutes and try again.",
			429,
		);
	const user = parse<User>(await store.get(keys.user(email)));
	if (!user || !(await verifyPassword(password, user.passwordHash)))
		throw new CloudError("The email or password is not correct.", 401);
	return user;
}

export async function getUser(store: CloudStore, id: string) {
	const email = await store.get(keys.userById(id));
	return email ? parse<User>(await store.get(keys.user(email))) : null;
}

async function teamIds(store: CloudStore, userId: string) {
	return parse<string[]>(await store.get(keys.userTeams(userId))) ?? [];
}

export async function listTeams(store: CloudStore, userId: string) {
	const teams: Team[] = [];
	for (const id of await teamIds(store, userId)) {
		const team = parse<Team>(await store.get(keys.team(id)));
		if (team?.members.some((member) => member.id === userId)) teams.push(team);
	}
	return teams;
}

export async function createTeam(
	store: CloudStore,
	user: User,
	input: { name?: unknown },
): Promise<Team> {
	const name = typeof input.name === "string" ? input.name.trim() : "";
	if (name.length < 1 || name.length > 80)
		throw new CloudError("Name the team workspace (up to 80 characters).", 400);
	const ids = await teamIds(store, user.id);
	if (ids.length >= MAX_TEAMS_PER_USER)
		throw new CloudError("You are in the maximum number of teams.", 400);
	const team: Team = {
		id: `team-${randomUUID()}`,
		name,
		joinCode: "",
		ownerId: user.id,
		members: [{ id: user.id, name: user.name }],
		createdAt: new Date().toISOString(),
	};
	for (let attempt = 0; attempt < 5 && !team.joinCode; attempt += 1) {
		const code = createJoinCode();
		if (await store.setIfAbsent(keys.teamCode(code), team.id))
			team.joinCode = code;
	}
	if (!team.joinCode)
		throw new CloudError("Could not create a join code.", 500);
	await store.set(keys.team(team.id), JSON.stringify(team));
	await store.set(keys.userTeams(user.id), JSON.stringify([...ids, team.id]));
	return team;
}

export async function joinTeam(
	store: CloudStore,
	user: User,
	input: { code?: unknown },
): Promise<Team> {
	const code =
		typeof input.code === "string"
			? input.code.trim().toUpperCase().replace(/\s+/g, "")
			: "";
	const normalized = /^[A-Z0-9]{8}$/.test(code)
		? `${code.slice(0, 4)}-${code.slice(4)}`
		: code;
	const teamId = await store.get(keys.teamCode(normalized));
	const team = teamId ? parse<Team>(await store.get(keys.team(teamId))) : null;
	if (!team) throw new CloudError("No team has this join code.", 404);
	if (!team.members.some((member) => member.id === user.id)) {
		if (team.members.length >= MAX_MEMBERS)
			throw new CloudError("This team is full.", 400);
		team.members.push({ id: user.id, name: user.name });
		await store.set(keys.team(team.id), JSON.stringify(team));
	}
	const ids = await teamIds(store, user.id);
	if (!ids.includes(team.id))
		await store.set(keys.userTeams(user.id), JSON.stringify([...ids, team.id]));
	return team;
}

export async function requireMembership(
	store: CloudStore,
	user: User,
	teamId: string,
) {
	const team = parse<Team>(await store.get(keys.team(teamId)));
	if (!team?.members.some((member) => member.id === user.id))
		throw new CloudError("You are not a member of this team.", 403);
	return team;
}

export async function readWorkspace(
	store: CloudStore,
	teamId: string,
): Promise<TeamWorkspace> {
	const revision = Number((await store.get(keys.workspaceRev(teamId))) ?? "0");
	const saved = parse<Omit<TeamWorkspace, "revision">>(
		await store.get(keys.workspace(teamId)),
	);
	return {
		revision,
		updatedAt: saved?.updatedAt ?? null,
		updatedBy: saved?.updatedBy ?? null,
		data: saved?.data ?? EMPTY,
	};
}

/** Validate a workspace with the same rules as a backup import. */
export function validateWorkspace(data: unknown): WorkspaceRecords {
	try {
		// Links to the built-in illustrative samples are allowed: every copy of
		// the app ships them.
		const parsed = parseWorkspaceExport(
			{
				format: "regap-local-export",
				version: 3,
				exportedAt: new Date().toISOString(),
				...(data && typeof data === "object" ? data : {}),
			},
			demoPapers.map((paper) => paper.id),
			demoGaps.map((gap) => gap.id),
		);
		return {
			customPapers: parsed.customPapers,
			customGaps: parsed.customGaps,
			savedGapIds: parsed.savedGapIds,
			experiments: parsed.experiments,
		};
	} catch (error) {
		throw new CloudError(
			error instanceof Error ? error.message : "The workspace is not valid.",
			400,
		);
	}
}

/**
 * Save a team workspace if nobody saved since `baseRevision`. On a conflict
 * the caller gets the current copy back, merges, and tries again.
 */
export async function writeWorkspace(
	store: CloudStore,
	user: User,
	teamId: string,
	input: { baseRevision?: unknown; data?: unknown },
): Promise<
	| { ok: true; workspace: TeamWorkspace }
	| { ok: false; workspace: TeamWorkspace }
> {
	const base = Number(input.baseRevision);
	if (!Number.isInteger(base) || base < 0)
		throw new CloudError("Missing the revision this change is based on.", 400);
	const data = validateWorkspace(input.data);
	const updatedAt = new Date().toISOString();
	const serialized = JSON.stringify({ updatedAt, updatedBy: user.name, data });
	if (serialized.length > MAX_WORKSPACE_BYTES)
		throw new CloudError(
			"This workspace is too large to sync (over 4 MB, the hosting limit). Remove some heatmaps or results.",
			413,
		);
	const result = await store.compareAndSet(
		keys.workspaceRev(teamId),
		keys.workspace(teamId),
		base,
		serialized,
	);
	if (!result.ok)
		return { ok: false, workspace: await readWorkspace(store, teamId) };
	return {
		ok: true,
		workspace: {
			revision: result.revision,
			updatedAt,
			updatedBy: user.name,
			data,
		},
	};
}
