import { setupCompleteness } from "./experiment-setup.ts";
import type { Experiment, ExperimentStatus } from "./research-data.ts";
import type {
	Gap,
	GapComment,
	GapSnapshot,
	GapVersion,
} from "./research-models";

export const MAX_VERSIONS = 50;
export const MAX_COMMENTS = 200;

export type ExperimentSnapshot = {
	title: string;
	hypothesis: string;
	baseline: string;
	metric: string;
	status: ExperimentStatus;
	resultCount: number;
	/** Required run-setup items recorded (absent in versions saved before setups existed). */
	setupRecorded?: number;
};

export type ExperimentVersion = {
	id: string;
	savedAt: string;
	author?: string;
	summary: string;
	snapshot: ExperimentSnapshot;
};

export type FieldChange = { label: string; before: string; after: string };

function newId(prefix: string) {
	return `${prefix}-${globalThis.crypto.randomUUID()}`;
}

function cap<T>(list: T[], max: number) {
	return list.length > max ? list.slice(list.length - max) : list;
}

export function gapSnapshot(gap: Gap): GapSnapshot {
	return {
		title: gap.title,
		description: gap.description,
		nextStep: gap.nextStep,
		sourceIds: [...gap.sourceIds],
		evidenceIds: [...(gap.evidenceIds ?? [])],
	};
}

export function experimentSnapshot(experiment: Experiment): ExperimentSnapshot {
	return {
		title: experiment.title,
		hypothesis: experiment.hypothesis,
		baseline: experiment.baseline,
		metric: experiment.metric,
		status: experiment.status,
		resultCount: experiment.results?.length ?? 0,
		...(experiment.setup
			? { setupRecorded: setupCompleteness(experiment.setup).recorded }
			: {}),
	};
}

const STATUS_LABEL: Record<ExperimentStatus, string> = {
	planned: "Planned",
	"in-progress": "In progress",
	complete: "Complete",
};

function countChange(label: string, before: number, after: number) {
	return { label, before: String(before), after: String(after) };
}

export function diffGapSnapshots(
	before: GapSnapshot,
	after: GapSnapshot,
): FieldChange[] {
	const changes: FieldChange[] = [];
	if (before.title !== after.title)
		changes.push({ label: "Title", before: before.title, after: after.title });
	if (before.description !== after.description)
		changes.push({
			label: "Description",
			before: before.description,
			after: after.description,
		});
	if (before.nextStep !== after.nextStep)
		changes.push({
			label: "Next step",
			before: before.nextStep,
			after: after.nextStep,
		});
	const sameSet = (a: string[], b: string[]) =>
		a.length === b.length && a.every((id) => b.includes(id));
	if (!sameSet(before.sourceIds, after.sourceIds))
		changes.push(
			countChange(
				"Source papers",
				before.sourceIds.length,
				after.sourceIds.length,
			),
		);
	if (!sameSet(before.evidenceIds, after.evidenceIds))
		changes.push(
			countChange(
				"Supporting passages",
				before.evidenceIds.length,
				after.evidenceIds.length,
			),
		);
	return changes;
}

export function diffExperimentSnapshots(
	before: ExperimentSnapshot,
	after: ExperimentSnapshot,
): FieldChange[] {
	const changes: FieldChange[] = [];
	for (const [key, label] of [
		["title", "Title"],
		["hypothesis", "Hypothesis"],
		["baseline", "Baseline"],
		["metric", "Success metric"],
	] as const) {
		if (before[key] !== after[key])
			changes.push({ label, before: before[key], after: after[key] });
	}
	if (before.status !== after.status)
		changes.push({
			label: "Status",
			before: STATUS_LABEL[before.status],
			after: STATUS_LABEL[after.status],
		});
	if (before.resultCount !== after.resultCount)
		changes.push(countChange("Results", before.resultCount, after.resultCount));
	if ((before.setupRecorded ?? 0) !== (after.setupRecorded ?? 0))
		changes.push(
			countChange(
				"Run setup items",
				before.setupRecorded ?? 0,
				after.setupRecorded ?? 0,
			),
		);
	return changes;
}

function summarize(changes: FieldChange[]) {
	if (changes.length === 0) return "Saved without changes";
	return `Changed ${changes
		.map((change) => change.label.toLowerCase())
		.join(", ")}`;
}

/**
 * Return `next` with a new version appended to its history. A record saved
 * before history existed first gets its previous state recorded, so the very
 * first tracked edit can still be compared and undone.
 */
export function withGapVersion(
	previous: Gap | undefined,
	next: Gap,
	options: { author?: string; summary?: string; now?: string } = {},
): Gap {
	const now = options.now ?? new Date().toISOString();
	const history = [...(previous?.history ?? next.history ?? [])];
	if (previous && history.length === 0)
		history.push({
			id: newId("version"),
			savedAt: previous.updatedAt ?? now,
			summary: "Earliest saved version",
			snapshot: gapSnapshot(previous),
		});
	const snapshot = gapSnapshot(next);
	const last = history.at(-1)?.snapshot;
	const summary =
		options.summary ??
		(last ? summarize(diffGapSnapshots(last, snapshot)) : "Created");
	history.push({
		id: newId("version"),
		savedAt: now,
		...(options.author ? { author: options.author } : {}),
		summary,
		snapshot,
	});
	return { ...next, history: cap(history, MAX_VERSIONS) };
}

export function withExperimentVersion(
	previous: Experiment | undefined,
	next: Experiment,
	options: { author?: string; summary?: string; now?: string } = {},
): Experiment {
	const now = options.now ?? new Date().toISOString();
	const history = [...(previous?.history ?? next.history ?? [])];
	if (previous && history.length === 0)
		history.push({
			id: newId("version"),
			savedAt: previous.createdAt,
			summary: "Earliest saved version",
			snapshot: experimentSnapshot(previous),
		});
	const snapshot = experimentSnapshot(next);
	const last = history.at(-1)?.snapshot;
	const summary =
		options.summary ??
		(last ? summarize(diffExperimentSnapshots(last, snapshot)) : "Created");
	history.push({
		id: newId("version"),
		savedAt: now,
		...(options.author ? { author: options.author } : {}),
		summary,
		snapshot,
	});
	return { ...next, history: cap(history, MAX_VERSIONS) };
}

/**
 * Build the gap a restore produces. Papers or passages that no longer exist
 * are left out so a restore never creates a dangling link.
 */
export function restoreGapVersion(
	gap: Gap,
	version: GapVersion,
	available: { paperIds: Set<string>; evidenceIdsForPapers: Set<string> },
): Gap {
	const sourceIds = version.snapshot.sourceIds.filter((id) =>
		available.paperIds.has(id),
	);
	return {
		...gap,
		title: version.snapshot.title,
		description: version.snapshot.description,
		nextStep: version.snapshot.nextStep,
		sourceIds: sourceIds.length ? sourceIds : gap.sourceIds,
		evidenceIds: version.snapshot.evidenceIds.filter((id) =>
			available.evidenceIdsForPapers.has(id),
		),
		confidence: "Needs validation",
		updatedAt: new Date().toISOString(),
	};
}

export function newComment(
	author: string,
	kind: GapComment["kind"],
	text: string,
	now = new Date().toISOString(),
): GapComment {
	return {
		id: newId("comment"),
		author: author.trim().slice(0, 80),
		kind,
		text: text.trim().slice(0, 2000),
		createdAt: now,
	};
}

export type ApprovalState = {
	approvedBy: string[];
	changesRequestedBy: string[];
};

/**
 * Each person's latest vote counts. A vote cast before the gap's most recent
 * edit no longer applies, because it approved different wording.
 */
export function approvalState(gap: Gap): ApprovalState {
	const since = gap.updatedAt ? Date.parse(gap.updatedAt) : 0;
	const latest = new Map<string, GapComment>();
	for (const comment of gap.comments ?? []) {
		if (comment.kind === "comment") continue;
		if (Date.parse(comment.createdAt) < since) continue;
		latest.set(comment.author.trim().toLowerCase(), comment);
	}
	const votes = [...latest.values()];
	return {
		approvedBy: votes
			.filter((vote) => vote.kind === "approve")
			.map((vote) => vote.author),
		changesRequestedBy: votes
			.filter((vote) => vote.kind === "request-changes")
			.map((vote) => vote.author),
	};
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown, max: number, allowEmpty = false) {
	return (
		typeof value === "string" &&
		value.length <= max &&
		(allowEmpty || value.trim().length > 0)
	);
}

function timestamp(value: unknown) {
	return text(value, 50) && !Number.isNaN(Date.parse(value as string));
}

function idList(value: unknown) {
	return (
		Array.isArray(value) &&
		value.length <= 1000 &&
		value.every((id) => text(id, 150))
	);
}

function versionHeader(value: Record<string, unknown>) {
	return (
		text(value.id, 150) &&
		(value.id as string).startsWith("version-") &&
		timestamp(value.savedAt) &&
		(value.author === undefined || text(value.author, 80)) &&
		text(value.summary, 300)
	);
}

export function isGapVersion(value: unknown): value is GapVersion {
	if (!isRecord(value) || !versionHeader(value) || !isRecord(value.snapshot))
		return false;
	const snap = value.snapshot;
	return (
		text(snap.title, 200) &&
		text(snap.description, 1500) &&
		text(snap.nextStep, 1000) &&
		idList(snap.sourceIds) &&
		idList(snap.evidenceIds)
	);
}

export function isExperimentVersion(
	value: unknown,
): value is ExperimentVersion {
	if (!isRecord(value) || !versionHeader(value) || !isRecord(value.snapshot))
		return false;
	const snap = value.snapshot;
	return (
		text(snap.title, 300) &&
		text(snap.hypothesis, 2000) &&
		text(snap.baseline, 1000) &&
		text(snap.metric, 1000) &&
		(snap.status === "planned" ||
			snap.status === "in-progress" ||
			snap.status === "complete") &&
		typeof snap.resultCount === "number" &&
		Number.isInteger(snap.resultCount) &&
		snap.resultCount >= 0 &&
		(snap.setupRecorded === undefined ||
			(typeof snap.setupRecorded === "number" &&
				Number.isInteger(snap.setupRecorded) &&
				snap.setupRecorded >= 0 &&
				snap.setupRecorded <= 100))
	);
}

export function isGapComment(value: unknown): value is GapComment {
	if (!isRecord(value)) return false;
	return (
		text(value.id, 150) &&
		(value.id as string).startsWith("comment-") &&
		text(value.author, 80) &&
		(value.kind === "comment" ||
			value.kind === "approve" ||
			value.kind === "request-changes") &&
		text(value.text, 2000, value.kind !== "comment") &&
		timestamp(value.createdAt)
	);
}

function uniqueIds(items: Array<{ id: string }>) {
	return new Set(items.map((item) => item.id)).size === items.length;
}

export function isVersionList<T extends { id: string }>(
	value: unknown,
	check: (item: unknown) => item is T,
): boolean {
	return (
		value === undefined ||
		(Array.isArray(value) &&
			value.length <= MAX_VERSIONS &&
			value.every(check) &&
			uniqueIds(value as T[]))
	);
}

export function isCommentList(value: unknown): boolean {
	return (
		value === undefined ||
		(Array.isArray(value) &&
			value.length <= MAX_COMMENTS &&
			value.every(isGapComment) &&
			uniqueIds(value as GapComment[]))
	);
}

/** Combine two histories (or comment threads) by ID, oldest first. */
export function unionTimeline<T extends { id: string }>(
	a: T[] | undefined,
	b: T[] | undefined,
	time: (item: T) => string,
	max: number,
): T[] | undefined {
	if (!a?.length && !b?.length) return undefined;
	const byId = new Map<string, T>();
	for (const item of [...(a ?? []), ...(b ?? [])])
		if (!byId.has(item.id)) byId.set(item.id, item);
	return cap(
		[...byId.values()].sort(
			(x, y) => Date.parse(time(x)) - Date.parse(time(y)),
		),
		max,
	);
}
