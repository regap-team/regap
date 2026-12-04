"use client";

import { CheckCircle2, FileText, Plus, X } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useModalFocus } from "@/hooks/use-modal-focus";
import type { Gap, Paper } from "@/lib/demo-data";
import { isUserPaper } from "@/lib/research-data";

type AddGapDialogProps = {
	papers: Paper[];
	onClose: () => void;
	onCreate: (gap: Gap) => void;
	initialGap?: Gap | null;
	/** Prefilled values for a new gap, e.g. from a suggestion. */
	draft?: Partial<Gap> | null;
};

export function AddGapDialog({
	papers,
	onClose,
	onCreate,
	initialGap,
	draft,
}: AddGapDialogProps) {
	const start = initialGap ?? draft ?? null;
	const [title, setTitle] = useState(start?.title ?? "");
	const [description, setDescription] = useState(start?.description ?? "");
	const [nextStep, setNextStep] = useState(start?.nextStep ?? "");
	const [sourceIds, setSourceIds] = useState<string[]>(start?.sourceIds ?? []);
	const [evidenceIds, setEvidenceIds] = useState<string[]>(
		start?.evidenceIds ?? [],
	);
	const [sourceError, setSourceError] = useState(false);
	const modalRef = useModalFocus<HTMLDivElement>(onClose);

	function toggleSource(id: string) {
		setSourceError(false);
		const removedIds = new Set(
			papers
				.find((paper) => paper.id === id)
				?.evidence?.map((evidence) => evidence.id) ?? [],
		);
		setEvidenceIds((previous) =>
			previous.filter((evidenceId) => !removedIds.has(evidenceId)),
		);
		setSourceIds((previous) =>
			previous.includes(id)
				? previous.filter((sourceId) => sourceId !== id)
				: [...previous, id],
		);
	}

	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (sourceIds.length === 0) {
			setSourceError(true);
			return;
		}
		if (!title.trim() || !description.trim() || !nextStep.trim()) return;

		onCreate({
			...initialGap,
			id: initialGap?.id ?? `gap-custom-${crypto.randomUUID()}`,
			title: title.trim(),
			description: description.trim(),
			nextStep: nextStep.trim(),
			confidence: "Needs validation",
			sourceIds,
			evidenceIds,
			updatedAt: new Date().toISOString(),
		});
	}

	return (
		<div className="modal-backdrop">
			<button
				type="button"
				className="modal-dismiss"
				aria-label="Close research gap dialog backdrop"
				onClick={onClose}
			/>
			<div
				ref={modalRef}
				className="workspace-modal"
				role="dialog"
				aria-modal="true"
				aria-labelledby="add-gap-heading"
				aria-describedby="add-gap-description"
			>
				<div className="modal-head">
					<div>
						<span className="eyebrow">FROM LITERATURE TO DISCOVERY</span>
						<h2 id="add-gap-heading">
							{initialGap ? "Edit candidate gap" : "New research gap"}
						</h2>
					</div>
					<button
						type="button"
						className="icon-button"
						aria-label="Close research gap dialog"
						onClick={onClose}
					>
						<X size={20} />
					</button>
				</div>
				<p className="modal-intro" id="add-gap-description">
					Capture a question grounded in literature. A candidate is not proof of
					novelty; validate it against prior work before making claims.
					{draft && !initialGap
						? " Prefilled from a suggestion: edit the wording and check the selected passages before you create it."
						: ""}
				</p>
				<form className="workspace-form" onSubmit={submit}>
					<label>
						Research question / gap title
						<input
							required
							maxLength={200}
							value={title}
							onChange={(event) => setTitle(event.target.value)}
							placeholder="e.g. Batching under dynamic GPU memory pressure"
						/>
					</label>
					<label>
						Why might this be unanswered?
						<textarea
							rows={3}
							required
							maxLength={1500}
							value={description}
							onChange={(event) => setDescription(event.target.value)}
							placeholder="Describe the limitation or open question in your own words..."
						/>
					</label>
					<label>
						What would you check next?
						<textarea
							rows={2}
							required
							maxLength={1000}
							value={nextStep}
							onChange={(event) => setNextStep(event.target.value)}
							placeholder="Find contradicting literature, compare baselines, and verify the gap."
						/>
					</label>
					<fieldset className="gap-source-fieldset">
						<legend>Connect supporting papers</legend>
						<p className="gap-source-intro">
							Select at least one paper. Illustrative examples are not verified
							sources.
						</p>
						<div className="gap-source-picker">
							{papers.map((paper) => (
								<label className="gap-source-choice" key={paper.id}>
									<input
										type="checkbox"
										checked={sourceIds.includes(paper.id)}
										onChange={() => toggleSource(paper.id)}
									/>
									<FileText size={17} aria-hidden="true" />
									<span>
										<strong>{paper.title}</strong>
										<small>
											{paper.year} ·{" "}
											{isUserPaper(paper)
												? "Your source"
												: "Illustrative example"}
										</small>
									</span>
								</label>
							))}
						</div>
						{sourceError && (
							<p className="gap-source-error" role="alert">
								Choose at least one linked paper.
							</p>
						)}
						<p className="gap-source-count">
							<CheckCircle2 size={14} aria-hidden="true" />
							{sourceIds.length} linked{" "}
							{sourceIds.length === 1 ? "paper" : "papers"}
						</p>
					</fieldset>
					<fieldset className="research-source-picker">
						<legend>Supporting source passages</legend>
						<p>
							Link captured evidence from your selected papers. Add passages in
							the source inspector first.
						</p>
						{papers
							.filter((paper) => sourceIds.includes(paper.id))
							.flatMap((paper) =>
								(paper.evidence ?? []).map((evidence) => (
									<label key={evidence.id} className="research-check">
										<input
											type="checkbox"
											checked={evidenceIds.includes(evidence.id)}
											onChange={(event) =>
												setEvidenceIds((previous) =>
													event.target.checked
														? [...previous, evidence.id]
														: previous.filter((id) => id !== evidence.id),
												)
											}
										/>
										<span>
											{evidence.location}: {evidence.quote}
										</span>
									</label>
								)),
							)}
					</fieldset>
					<div className="modal-actions">
						<button type="button" className="ghost-button" onClick={onClose}>
							Cancel
						</button>
						<button type="submit" className="primary-button">
							<Plus size={17} />
							{initialGap ? "Save candidate changes" : "Create candidate gap"}
						</button>
					</div>
				</form>
			</div>
		</div>
	);
}
