"use client";

import { History, RotateCcw } from "lucide-react";
import { useState } from "react";
import type { FieldChange } from "@/lib/version-history";

type VersionEntry = {
	id: string;
	savedAt: string;
	author?: string;
	summary: string;
};

function when(value: string) {
	return new Intl.DateTimeFormat(undefined, {
		dateStyle: "medium",
		timeStyle: "short",
	}).format(new Date(value));
}

function clip(text: string) {
	return text.length > 220 ? `${text.slice(0, 220)}…` : text;
}

/**
 * Newest-first list of saved versions. Each entry can show what changed
 * compared with the version before it, and older entries can be restored.
 */
export function VersionHistory<T extends VersionEntry>({
	label,
	versions,
	diff,
	onRestore,
}: {
	label: string;
	versions: T[];
	diff: (previous: T, current: T) => FieldChange[];
	onRestore?: (version: T) => void;
}) {
	const [openId, setOpenId] = useState<string | null>(null);
	if (versions.length === 0) return null;
	const latestId = versions.at(-1)?.id;
	const ordered = versions
		.map((version, index) => ({ version, previous: versions[index - 1] }))
		.reverse();

	return (
		<details className="version-history">
			<summary>
				<History size={15} /> {label}{" "}
				<span className="version-count">
					{versions.length} {versions.length === 1 ? "version" : "versions"}
				</span>
			</summary>
			<ol className="version-list">
				{ordered.map(({ version, previous }) => {
					const changes = previous ? diff(previous, version) : [];
					const open = openId === version.id;
					return (
						<li key={version.id} className="version-item">
							<div className="version-head">
								<div>
									<strong>{version.summary}</strong>
									<span>
										{when(version.savedAt)}
										{version.author ? ` · ${version.author}` : ""}
										{version.id === latestId ? " · current" : ""}
									</span>
								</div>
								<div className="version-actions">
									{changes.length > 0 && (
										<button
											type="button"
											className="text-button"
											aria-expanded={open}
											onClick={() => setOpenId(open ? null : version.id)}
										>
											{open ? "Hide changes" : "Show changes"}
										</button>
									)}
									{onRestore && version.id !== latestId && (
										<button
											type="button"
											className="text-button"
											onClick={() => onRestore(version)}
										>
											<RotateCcw size={13} /> Restore
										</button>
									)}
								</div>
							</div>
							{open && (
								<dl className="version-diff">
									{changes.map((change) => (
										<div key={change.label}>
											<dt>{change.label}</dt>
											<dd>
												<del>{clip(change.before)}</del>
												<ins>{clip(change.after)}</ins>
											</dd>
										</div>
									))}
								</dl>
							)}
						</li>
					);
				})}
			</ol>
		</details>
	);
}
