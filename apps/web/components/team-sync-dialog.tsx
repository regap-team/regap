"use client";

import {
	CloudOff,
	Copy,
	LogOut,
	RefreshCw,
	UserPlus,
	Users,
	X,
} from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { useModalFocus } from "@/hooks/use-modal-focus";
import {
	type CloudStatus,
	type CloudTeam,
	cloud,
	type SyncOutcome,
	syncWorkspace,
} from "@/lib/cloud-client";
import { describePdfSync, syncPdfs } from "@/lib/pdf-sync";
import { MAX_SHARED_PDF_BYTES } from "@/lib/shared-pdfs";
import type { WorkspaceRecords } from "@/lib/workspace-merge";

export type TeamLink = {
	teamId: string;
	teamName: string;
	revision: number;
	syncedAt: string;
};

export function isTeamLink(value: unknown): value is TeamLink | null {
	if (value === null) return true;
	if (!value || typeof value !== "object") return false;
	const link = value as Record<string, unknown>;
	return (
		typeof link.teamId === "string" &&
		typeof link.teamName === "string" &&
		typeof link.revision === "number" &&
		typeof link.syncedAt === "string"
	);
}

function timeAgo(iso: string) {
	const seconds = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
	if (seconds < 60) return "just now";
	if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
	if (seconds < 86_400) return `${Math.round(seconds / 3600)} h ago`;
	return new Date(iso).toLocaleDateString();
}

export function TeamSyncDialog({
	link,
	local,
	onSynced,
	onLinkChange,
	onClose,
}: {
	link: TeamLink | null;
	local: () => WorkspaceRecords;
	onSynced: (outcome: SyncOutcome, team: { id: string; name: string }) => void;
	onLinkChange: (link: TeamLink | null) => void;
	onClose: () => void;
}) {
	const dialogRef = useModalFocus<HTMLDivElement>(onClose);
	const [status, setStatus] = useState<CloudStatus | null>(null);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [mode, setMode] = useState<"login" | "signup">("login");
	const [email, setEmail] = useState("");
	const [name, setName] = useState("");
	const [password, setPassword] = useState("");
	const [teamName, setTeamName] = useState("");
	const [joinCode, setJoinCode] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [message, setMessage] = useState<string | null>(null);

	async function refresh() {
		try {
			setStatus(await cloud.status());
			setLoadError(null);
		} catch (cause) {
			setLoadError(
				cause instanceof Error ? cause.message : "Could not reach the server.",
			);
		}
	}

	// biome-ignore lint/correctness/useExhaustiveDependencies: load once when the dialog opens
	useEffect(() => {
		void refresh();
	}, []);

	async function run(action: () => Promise<void>) {
		setBusy(true);
		setError(null);
		setMessage(null);
		try {
			await action();
		} catch (cause) {
			setError(
				cause instanceof Error ? cause.message : "Something went wrong.",
			);
		} finally {
			setBusy(false);
		}
	}

	function submitAccount(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		void run(async () => {
			if (mode === "signup") await cloud.signUp(email, name, password);
			else await cloud.logIn(email, password);
			setPassword("");
			await refresh();
		});
	}

	function syncWith(team: CloudTeam | { id: string; name: string }) {
		void run(async () => {
			const outcome = await syncWorkspace(team.id, local());
			onSynced(outcome, team);
			onLinkChange({
				teamId: team.id,
				teamName: team.name,
				revision: outcome.revision,
				syncedAt: outcome.syncedAt,
			});
			const synced = `Synced with ${team.name} (revision ${outcome.revision}).`;
			setMessage(`${synced} Syncing PDFs…`);
			// The records are saved; a PDF problem is reported, not thrown.
			try {
				const report = await syncPdfs(
					team.id,
					outcome.workspace.customPapers.map((paper) => paper.id),
					(done, total) => {
						if (total) setMessage(`${synced} Syncing PDFs ${done}/${total}…`);
					},
				);
				setMessage(`${synced} ${describePdfSync(report)}`);
			} catch (cause) {
				setMessage(
					`${synced} PDFs were not synced: ${cause instanceof Error ? cause.message : "the PDF service is unavailable"}.`,
				);
			}
		});
	}

	const signedIn = status?.configured && status.user;
	const activeTeam = status?.teams.find((team) => team.id === link?.teamId);

	return (
		<div className="modal-backdrop">
			<button
				type="button"
				className="modal-dismiss"
				aria-label="Close team dialog backdrop"
				onClick={onClose}
			/>
			<div
				ref={dialogRef}
				className="workspace-modal team-modal"
				role="dialog"
				aria-modal="true"
				aria-labelledby="team-heading"
			>
				<div className="modal-head">
					<div>
						<span className="eyebrow">TEAM WORKSPACE</span>
						<h2 id="team-heading">Work on one project together</h2>
					</div>
					<button
						type="button"
						className="icon-button"
						aria-label="Close team dialog"
						onClick={onClose}
					>
						<X size={20} />
					</button>
				</div>

				{!status && !loadError && <p className="modal-intro">Checking…</p>}
				{loadError && (
					<p className="research-error" role="alert">
						{loadError}
					</p>
				)}

				{status && !status.configured && (
					<div className="team-offline">
						<CloudOff size={22} />
						<p>
							Team sync is not set up on this deployment yet. Everything still
							works in this browser, and you can share work with{" "}
							<strong>Export workspace</strong> and{" "}
							<strong>Import backup</strong> (merge).
						</p>
					</div>
				)}

				{status?.configured && !status.user && (
					<form className="workspace-form" onSubmit={submitAccount}>
						<p className="modal-intro">
							Sign in to save this workspace on the server and share it with
							your team. Sync merges records; it never deletes your local work.
						</p>
						<fieldset className="gap-filter-controls team-mode">
							<legend className="sr-only">Account</legend>
							<button
								type="button"
								aria-pressed={mode === "login"}
								onClick={() => setMode("login")}
							>
								Sign in
							</button>
							<button
								type="button"
								aria-pressed={mode === "signup"}
								onClick={() => setMode("signup")}
							>
								Create account
							</button>
						</fieldset>
						<label>
							Email
							<input
								type="email"
								autoComplete="email"
								required
								value={email}
								onChange={(event) => setEmail(event.target.value)}
							/>
						</label>
						{mode === "signup" && (
							<label>
								Name shown to teammates
								<input
									required
									maxLength={80}
									autoComplete="name"
									value={name}
									onChange={(event) => setName(event.target.value)}
								/>
							</label>
						)}
						<label>
							Password
							<input
								type="password"
								required
								minLength={mode === "signup" ? 8 : 1}
								autoComplete={
									mode === "signup" ? "new-password" : "current-password"
								}
								value={password}
								onChange={(event) => setPassword(event.target.value)}
							/>
						</label>
						<button type="submit" className="primary-button" disabled={busy}>
							{mode === "signup" ? "Create account" : "Sign in"}
						</button>
					</form>
				)}

				{signedIn && status.user && (
					<div className="team-body">
						<div className="team-account">
							<span>
								Signed in as <strong>{status.user.name}</strong> (
								{status.user.email})
							</span>
							<button
								type="button"
								className="text-action"
								onClick={() =>
									run(async () => {
										await cloud.logOut();
										onLinkChange(null);
										await refresh();
									})
								}
							>
								<LogOut size={13} /> Sign out
							</button>
						</div>

						{link && (
							<div className="team-active">
								<div>
									<span className="result-kicker">SYNCING WITH</span>
									<strong>{link.teamName}</strong>
									<small>
										Revision {link.revision} · last synced{" "}
										{timeAgo(link.syncedAt)}
									</small>
								</div>
								<button
									type="button"
									className="primary-button"
									disabled={busy}
									onClick={() =>
										syncWith(
											activeTeam ?? { id: link.teamId, name: link.teamName },
										)
									}
								>
									<RefreshCw size={16} className={busy ? "spin" : ""} /> Sync
									now
								</button>
							</div>
						)}

						<h3 className="team-subhead">Your teams</h3>
						{status.teams.length === 0 && (
							<p className="pdf-hint">
								Create a team, or join one with a code from a teammate.
							</p>
						)}
						<ul className="team-list">
							{status.teams.map((team) => (
								<li key={team.id}>
									<Users size={16} />
									<span>
										<strong>{team.name}</strong>
										<small>
											{team.members.map((member) => member.name).join(", ")}
										</small>
									</span>
									<button
										type="button"
										className="team-code"
										title="Copy join code"
										onClick={() => {
											void navigator.clipboard
												?.writeText(team.joinCode)
												.then(() =>
													setMessage(`Copied join code ${team.joinCode}.`),
												);
										}}
									>
										{team.joinCode} <Copy size={12} />
									</button>
									<button
										type="button"
										className="ghost-button"
										disabled={busy}
										onClick={() => syncWith(team)}
									>
										{link?.teamId === team.id ? "Sync" : "Use & sync"}
									</button>
								</li>
							))}
						</ul>

						<div className="team-forms">
							<form
								className="workspace-form"
								onSubmit={(event) => {
									event.preventDefault();
									void run(async () => {
										const team = await cloud.createTeam(teamName);
										setTeamName("");
										await refresh();
										setMessage(
											`Created ${team.name}. Share the code ${team.joinCode} with your teammates.`,
										);
									});
								}}
							>
								<label>
									New team
									<input
										required
										maxLength={80}
										placeholder="e.g. Capstone team 5"
										value={teamName}
										onChange={(event) => setTeamName(event.target.value)}
									/>
								</label>
								<button type="submit" className="ghost-button" disabled={busy}>
									<Users size={15} /> Create team
								</button>
							</form>
							<form
								className="workspace-form"
								onSubmit={(event) => {
									event.preventDefault();
									void run(async () => {
										const team = await cloud.joinTeam(joinCode);
										setJoinCode("");
										await refresh();
										setMessage(
											`Joined ${team.name}. Press “Use & sync” to load it.`,
										);
									});
								}}
							>
								<label>
									Join with a code
									<input
										required
										placeholder="ABCD-2345"
										autoCapitalize="characters"
										value={joinCode}
										onChange={(event) => setJoinCode(event.target.value)}
									/>
								</label>
								<button type="submit" className="ghost-button" disabled={busy}>
									<UserPlus size={15} /> Join team
								</button>
							</form>
						</div>
						<p className="pdf-hint">
							Sync merges by record: new papers, passages, gaps, experiments and
							results from either side are kept. Deleting something locally does
							not delete it from the team copy. Attached PDFs up to{" "}
							{MAX_SHARED_PDF_BYTES / 1_000_000} MB are shared too; when two
							copies differ, the one attached most recently wins.
						</p>
					</div>
				)}

				{error && (
					<p className="research-error" role="alert">
						{error}
					</p>
				)}
				{message && (
					<p className="result-import-status" role="status">
						{message}
					</p>
				)}
			</div>
		</div>
	);
}
