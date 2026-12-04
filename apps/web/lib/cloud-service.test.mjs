import assert from "node:assert/strict";
import test from "node:test";

import {
	createJoinCode,
	createSessionToken,
	hashPassword,
	readSessionToken,
	verifyPassword,
} from "./cloud/auth.ts";
import {
	CloudError,
	createTeam,
	joinTeam,
	listTeams,
	logIn,
	readWorkspace,
	requireMembership,
	signUp,
	writeWorkspace,
} from "./cloud/service.ts";
import { getCloudStore, MemoryStore } from "./cloud/store.ts";

const workspace = {
	customPapers: [
		{
			id: "manual-a",
			title: "Paper",
			authors: "A. Author",
			year: 2024,
			venue: "Venue",
			summary: "Summary",
			limitation: "Limitation",
		},
	],
	customGaps: [],
	savedGapIds: [],
	experiments: [],
};

test("passwords are salted and verified; sessions are signed and expire", async () => {
	const hash = await hashPassword("correct horse");
	assert.match(hash, /^scrypt\$/);
	assert.notEqual(hash, await hashPassword("correct horse"));
	assert.equal(await verifyPassword("correct horse", hash), true);
	assert.equal(await verifyPassword("wrong", hash), false);
	const secret = "x".repeat(40);
	const token = createSessionToken("user-1", secret, 1_000);
	assert.equal(readSessionToken(token, secret, 2_000), "user-1");
	assert.equal(readSessionToken(token, "y".repeat(40), 2_000), null);
	assert.equal(
		readSessionToken(token.replace("user-1", "user-2"), secret, 2_000),
		null,
	);
	assert.equal(readSessionToken(token, secret, 1_000 + 15 * 86_400_000), null);
	assert.match(createJoinCode(), /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
});

test("accounts: sign up once, sign in, and rate-limit guessing", async () => {
	const store = new MemoryStore();
	const user = await signUp(store, {
		email: " Jo@Example.com ",
		name: "Jo",
		password: "password1",
	});
	assert.equal(user.email, "jo@example.com");
	await assert.rejects(
		signUp(store, {
			email: "jo@example.com",
			name: "Jo",
			password: "password1",
		}),
		(error) => error instanceof CloudError && error.status === 409,
	);
	await assert.rejects(
		signUp(store, { email: "bad", name: "x", password: "password1" }),
	);
	await assert.rejects(
		signUp(store, { email: "a@b.co", name: "x", password: "short" }),
	);
	assert.equal(
		(await logIn(store, { email: "jo@example.com", password: "password1" })).id,
		user.id,
	);
	await assert.rejects(
		logIn(store, { email: "jo@example.com", password: "nope" }),
		(error) => error.status === 401,
	);
	for (let n = 0; n < 8; n += 1)
		await logIn(store, { email: "jo@example.com", password: "nope" }).catch(
			() => {},
		);
	await assert.rejects(
		logIn(store, { email: "jo@example.com", password: "password1" }),
		(error) => error.status === 429,
	);
});

test("teams: create, join by code, membership checks and optimistic saves", async () => {
	const store = new MemoryStore();
	const owner = await signUp(store, {
		email: "a@x.io",
		name: "A",
		password: "password1",
	});
	const mate = await signUp(store, {
		email: "b@x.io",
		name: "B",
		password: "password1",
	});
	const outsider = await signUp(store, {
		email: "c@x.io",
		name: "C",
		password: "password1",
	});
	const team = await createTeam(store, owner, { name: "Capstone team" });
	await joinTeam(store, mate, {
		code: team.joinCode.replace("-", "").toLowerCase(),
	});
	assert.deepEqual(
		(await listTeams(store, mate.id)).map((t) => t.members.length),
		[2],
	);
	await assert.rejects(
		requireMembership(store, outsider, team.id),
		(error) => error.status === 403,
	);
	await assert.rejects(
		joinTeam(store, outsider, { code: "ZZZZ-ZZZZ" }),
		(e) => e.status === 404,
	);

	assert.equal((await readWorkspace(store, team.id)).revision, 0);
	const first = await writeWorkspace(store, owner, team.id, {
		baseRevision: 0,
		data: workspace,
	});
	assert.equal(first.ok, true);
	assert.equal(first.workspace.revision, 1);
	// A teammate still on revision 0 gets a conflict and the current copy.
	const stale = await writeWorkspace(store, mate, team.id, {
		baseRevision: 0,
		data: workspace,
	});
	assert.equal(stale.ok, false);
	assert.equal(stale.workspace.revision, 1);
	assert.equal(stale.workspace.updatedBy, "A");
	assert.equal(stale.workspace.data.customPapers.length, 1);
	await assert.rejects(
		writeWorkspace(store, mate, team.id, {
			baseRevision: 1,
			data: {
				...workspace,
				experiments: [{ id: "experiment-x", gapId: "gap-missing" }],
			},
		}),
		(error) => error.status === 400,
	);
});

test("cloud storage is off unless configured", () => {
	assert.equal(getCloudStore({}), null);
	assert.equal(
		getCloudStore({ REGAP_DEV_MEMORY_STORE: "1", NODE_ENV: "production" }),
		null,
	);
	assert.ok(
		getCloudStore({ REGAP_DEV_MEMORY_STORE: "1", NODE_ENV: "development" }),
	);
	assert.ok(
		getCloudStore({ KV_REST_API_URL: "https://x", KV_REST_API_TOKEN: "t" }),
	);
});

test("client sync merges both sides and retries after a teammate's save", async () => {
	const { syncWorkspace } = await import("./cloud-client.ts");
	const store = new MemoryStore();
	const a = await signUp(store, {
		email: "a@y.io",
		name: "A",
		password: "password1",
	});
	const b = await signUp(store, {
		email: "b@y.io",
		name: "B",
		password: "password1",
	});
	const team = await createTeam(store, a, { name: "T" });
	await joinTeam(store, b, { code: team.joinCode });
	const paper = (id) => ({ ...workspace.customPapers[0], id, title: id });
	const local = (ids) => ({ ...workspace, customPapers: ids.map(paper) });
	let interfere = true;
	const api = (user) => ({
		readWorkspace: (id) => readWorkspace(store, id),
		writeWorkspace: async (id, base, data) => {
			if (interfere && user === a) {
				interfere = false;
				// B saves first, so A's write is based on a stale revision.
				await syncWorkspace(id, local(["manual-b"]), api(b));
			}
			return writeWorkspace(store, user, id, { baseRevision: base, data });
		},
	});
	const outcome = await syncWorkspace(team.id, local(["manual-a"]), api(a));
	assert.deepEqual(outcome.workspace.customPapers.map((p) => p.id).sort(), [
		"manual-a",
		"manual-b",
	]);
	assert.equal(outcome.pulled.papers.added, 1);
	assert.equal(outcome.revision, 2);
	const saved = await readWorkspace(store, team.id);
	assert.equal(saved.data.customPapers.length, 2);
	assert.equal(saved.updatedBy, "A");
});
