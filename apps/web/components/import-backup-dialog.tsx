"use client";

import { GitMerge, Replace, X } from "lucide-react";
import { useModalFocus } from "@/hooks/use-modal-focus";
import type { WorkspaceRecords } from "@/lib/workspace-merge";

function summary(records: WorkspaceRecords) {
	const passages = records.customPapers.reduce(
		(sum, paper) => sum + (paper.evidence?.length ?? 0),
		0,
	);
	const results = records.experiments.reduce(
		(sum, experiment) => sum + (experiment.results?.length ?? 0),
		0,
	);
	const n = (count: number, one: string, many: string) =>
		`${count} ${count === 1 ? one : many}`;
	return [
		n(records.customPapers.length, "paper", "papers"),
		n(passages, "passage", "passages"),
		n(records.customGaps.length, "gap", "gaps"),
		n(records.experiments.length, "experiment", "experiments"),
		n(results, "result", "results"),
	].join(" · ");
}

export function ImportBackupDialog({
	fileName,
	incoming,
	current,
	onMerge,
	onReplace,
	onClose,
}: {
	fileName: string;
	incoming: WorkspaceRecords;
	current: WorkspaceRecords;
	onMerge: () => void;
	onReplace: () => void;
	onClose: () => void;
}) {
	const dialogRef = useModalFocus<HTMLDivElement>(onClose);
	return (
		<div className="modal-backdrop">
			<button
				type="button"
				className="modal-dismiss"
				aria-label="Close import dialog backdrop"
				onClick={onClose}
			/>
			<div
				ref={dialogRef}
				className="workspace-modal import-modal"
				role="dialog"
				aria-modal="true"
				aria-labelledby="import-heading"
			>
				<div className="modal-head">
					<div>
						<span className="eyebrow">IMPORT BACKUP</span>
						<h2 id="import-heading">How should this backup be added?</h2>
					</div>
					<button
						type="button"
						className="icon-button"
						aria-label="Close import dialog"
						onClick={onClose}
					>
						<X size={20} />
					</button>
				</div>
				<dl className="import-compare">
					<div>
						<dt>In {fileName}</dt>
						<dd>{summary(incoming)}</dd>
					</div>
					<div>
						<dt>In this browser now</dt>
						<dd>{summary(current)}</dd>
					</div>
				</dl>
				<div className="import-choices">
					<button type="button" className="import-choice" onClick={onMerge}>
						<GitMerge size={20} />
						<span>
							<strong>Merge into my workspace</strong>
							<small>
								Adds new papers, passages, gaps, experiments and results.
								Records already here are kept; matching ones are combined.
							</small>
						</span>
					</button>
					<button
						type="button"
						className="import-choice import-choice--danger"
						onClick={onReplace}
					>
						<Replace size={20} />
						<span>
							<strong>Replace my workspace</strong>
							<small>
								Removes what is in this browser now and loads only the backup.
								Export first if you want to keep it.
							</small>
						</span>
					</button>
				</div>
				<div className="modal-actions">
					<button type="button" className="ghost-button" onClick={onClose}>
						Cancel
					</button>
				</div>
			</div>
		</div>
	);
}
