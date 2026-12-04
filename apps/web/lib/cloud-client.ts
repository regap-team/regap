import {
	type MergeReport,
	mergeWorkspaces,
	type WorkspaceRecords,
} from "./workspace-merge.ts";

export type CloudUser = { id: string; email: string; name: string };
export type CloudTeam = {
	id: string;
	name: string;
	joinCode: string;
	ownerId: string;
	members: Array<{ id: string; name: string }>;
};
export type CloudWorkspace = {
	revision: number;
	updatedAt: string | null;
	updatedBy: string | null;
	data: WorkspaceRecords;
};
export type CloudStatus = {
	configured: boolean;
	user: CloudUser | null;
	teams: CloudTeam[];
};

async function call<T>(
	path: string,
	init: { method?: string; body?: unknown } = {},
): Promise<{ status: number; body: T & { error?: string } }> {
	const response = await fetch(path, {
		method: init.method ?? "GET",
		headers:
			init.method && init.method !== "GET"
				? { "Content-Type": "application/json", "X-Regap-Client": "1" }
				: undefined,
		body: init.body === undefined ? undefined : JSON.stringify(init.body),
		credentials: "same-origin",
		cache: "no-store",
	});
	const body = (await response.json().catch(() => ({}))) as T & {
		error?: string;
	};
	return { status: response.status, body };
}

function ensure<T>(result: { status: number; body: T & { error?: string } }) {
	if (result.status >= 400 && result.status !== 409)
		throw new Error(result.body.error ?? `Request failed (${result.status}).`);
	return result.body;
}

export const cloud = {
	status: async () =>
		ensure(await call<CloudStatus>("/api/cloud/status")) as CloudStatus,
	signUp: async (email: string, name: string, password: string) =>
		ensure(
			await call<{ user: CloudUser }>("/api/cloud/signup", {
				method: "POST",
				body: { email, name, password },
			}),
		).user,
	logIn: async (email: string, password: string) =>
		ensure(
			await call<{ user: CloudUser }>("/api/cloud/login", {
				method: "POST",
				body: { email, password },
			}),
		).user,
	logOut: async () => {
		ensure(await call("/api/cloud/logout", { method: "POST", body: {} }));
	},
	createTeam: async (name: string) =>
		ensure(
			await call<{ team: CloudTeam }>("/api/cloud/teams", {
				method: "POST",
				body: { name },
			}),
		).team,
	joinTeam: async (code: string) =>
		ensure(
			await call<{ team: CloudTeam }>("/api/cloud/teams/join", {
				method: "POST",
				body: { code },
			}),
		).team,
	readWorkspace: async (teamId: string) =>
		ensure(
			await call<{ workspace: CloudWorkspace }>(
				`/api/cloud/teams/${encodeURIComponent(teamId)}/workspace`,
			),
		).workspace,
	writeWorkspace: async (
		teamId: string,
		baseRevision: number,
		data: WorkspaceRecords,
	) =>
		ensure(
			await call<{ ok: boolean; workspace: CloudWorkspace }>(
				`/api/cloud/teams/${encodeURIComponent(teamId)}/workspace`,
				{ method: "PUT", body: { baseRevision, data } },
			),
		),
};

export type SyncOutcome = {
	workspace: WorkspaceRecords;
	/** What the team copy added to this browser. */
	pulled: MergeReport;
	revision: number;
	syncedAt: string;
};

/**
 * Two-way sync: merge the team copy into the local workspace, then save the
 * result as the next team revision. If a teammate saved in between, fetch
 * their copy, merge again and retry. Nothing is deleted on either side.
 */
export async function syncWorkspace(
	teamId: string,
	local: WorkspaceRecords,
	api: Pick<typeof cloud, "readWorkspace" | "writeWorkspace"> = cloud,
): Promise<SyncOutcome> {
	let remote = await api.readWorkspace(teamId);
	for (let attempt = 0; attempt < 4; attempt += 1) {
		const { workspace, report } = mergeWorkspaces(local, remote.data);
		const result = await api.writeWorkspace(teamId, remote.revision, workspace);
		if (result.ok)
			return {
				workspace,
				pulled: report,
				revision: result.workspace.revision,
				syncedAt: result.workspace.updatedAt ?? new Date().toISOString(),
			};
		remote = result.workspace;
	}
	throw new Error(
		"Teammates are saving at the same time. Wait a moment and sync again.",
	);
}
