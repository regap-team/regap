"use client";

import { Download, FileUp, X } from "lucide-react";
import { type ChangeEvent, type FormEvent, useRef, useState } from "react";
import { useModalFocus } from "@/hooks/use-modal-focus";
import type { Gap } from "@/lib/research-models";
import {
	groupRuns,
	RESULTS_CSV_TEMPLATE,
	type ResultRun,
	resultsFromFile,
	runTitle,
} from "@/lib/results-import";

export type RunImport = {
	gapId: string;
	hypothesis: string;
	baseline: string;
	metric: string;
	runs: ResultRun[];
	source: string;
};

/**
 * Create one experiment per attack and ε straight from the files an
 * experiment script writes, instead of typing each sample in.
 */
export function ImportRunsDialog({
	gaps,
	initialGapId,
	onImport,
	onClose,
}: {
	gaps: Gap[];
	initialGapId?: string;
	onImport: (request: RunImport) => string | null;
	onClose: () => void;
}) {
	const modalRef = useModalFocus<HTMLDivElement>(onClose);
	const fileRef = useRef<HTMLInputElement>(null);
	const [gapId, setGapId] = useState(initialGapId ?? gaps[0]?.id ?? "");
	const [runs, setRuns] = useState<ResultRun[]>([]);
	const [chosen, setChosen] = useState<string[]>([]);
	const [source, setSource] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [hypothesis, setHypothesis] = useState(
		"A small perturbation changes the model's prediction while its explanation heatmap stays similar to the clean one.",
	);
	const [baseline, setBaseline] = useState(
		"The same images without perturbation (clean inputs).",
	);
	const [metric, setMetric] = useState(
		"Share of predictions that change, and heatmap similarity between clean and perturbed inputs.",
	);

	async function readFiles(event: ChangeEvent<HTMLInputElement>) {
		const files = [...(event.target.files ?? [])];
		event.target.value = "";
		if (!files.length) return;
		try {
			if (files.some((file) => file.size > 20_000_000))
				throw new Error("One of these files is too large.");
			const all = [];
			for (const file of files)
				all.push(...resultsFromFile(file.name, await file.text()));
			const grouped = groupRuns(all);
			if (!grouped.length) throw new Error("No results were found.");
			setRuns(grouped);
			setChosen(grouped.map((run) => run.key));
			setSource(files.map((file) => file.name).join(", "));
			setError(null);
		} catch (problem) {
			setRuns([]);
			setError(
				problem instanceof Error
					? problem.message
					: "These files could not be read.",
			);
		}
	}

	function downloadTemplate() {
		const url = URL.createObjectURL(
			new Blob([RESULTS_CSV_TEMPLATE], { type: "text/csv" }),
		);
		const link = document.createElement("a");
		link.href = url;
		link.download = "regap-results-template.csv";
		link.click();
		URL.revokeObjectURL(url);
	}

	function submit(event: FormEvent) {
		event.preventDefault();
		const selected = runs.filter((run) => chosen.includes(run.key));
		if (!gapId || !selected.length) return;
		const problem = onImport({
			gapId,
			hypothesis: hypothesis.trim(),
			baseline: baseline.trim(),
			metric: metric.trim(),
			runs: selected,
			source,
		});
		if (problem) setError(problem);
	}

	return (
		<div className="modal-backdrop">
			<button
				type="button"
				className="modal-dismiss"
				aria-label="Close import runs dialog backdrop"
				onClick={onClose}
			/>
			<div
				ref={modalRef}
				className="workspace-modal import-runs"
				role="dialog"
				aria-modal="true"
				aria-labelledby="import-runs-heading"
			>
				<div className="modal-head">
					<div>
						<span className="eyebrow">FROM YOUR SCRIPT</span>
						<h2 id="import-runs-heading">Import experiment runs</h2>
					</div>
					<button
						type="button"
						className="icon-button"
						aria-label="Close import runs dialog"
						onClick={onClose}
					>
						<X size={20} />
					</button>
				</div>
				<p className="modal-intro">
					Choose the results files your experiment script wrote (the{" "}
					<code>results-*.json</code> files from <code>fgsm_gradcam.py</code>,
					or any CSV with one row per sample). Each attack and ε becomes its own
					experiment; importing the same files again only adds new samples.
				</p>
				<form className="workspace-form" onSubmit={submit}>
					<label>
						Linked gap{" "}
						<select
							value={gapId}
							required
							onChange={(event) => setGapId(event.target.value)}
						>
							{gaps.map((gap) => (
								<option key={gap.id} value={gap.id}>
									{gap.title}
								</option>
							))}
						</select>
					</label>
					<div className="import-runs-files">
						<button
							type="button"
							className="ghost-button"
							onClick={() => fileRef.current?.click()}
						>
							<FileUp size={15} /> Choose results files
						</button>
						<button
							type="button"
							className="text-button"
							onClick={downloadTemplate}
						>
							<Download size={13} /> CSV template
						</button>
						<input
							ref={fileRef}
							type="file"
							multiple
							accept="application/json,.json,text/csv,.csv"
							className="sr-only"
							tabIndex={-1}
							aria-label="Results files"
							onChange={readFiles}
						/>
					</div>
					{error && (
						<p className="research-error" role="alert">
							{error}
						</p>
					)}
					{runs.length > 0 && (
						<fieldset className="import-runs-list">
							<legend>Runs found in {source}</legend>
							{runs.map((run) => (
								<label key={run.key} className="import-run">
									<input
										type="checkbox"
										checked={chosen.includes(run.key)}
										onChange={(event) =>
											setChosen((previous) =>
												event.target.checked
													? [...previous, run.key]
													: previous.filter((key) => key !== run.key),
											)
										}
									/>
									<span>
										<strong>{runTitle(run)}</strong>
										<small>
											{run.results.length} samples
											{run.total > run.results.length
												? ` (first ${run.results.length} of ${run.total})`
												: ""}{" "}
											· {(run.flipRate * 100).toFixed(1)}% prediction changed
										</small>
									</span>
								</label>
							))}
						</fieldset>
					)}
					{runs.length > 0 && (
						<>
							<label>
								Hypothesis{" "}
								<textarea
									rows={2}
									required
									maxLength={2000}
									value={hypothesis}
									onChange={(event) => setHypothesis(event.target.value)}
								/>
							</label>
							<label>
								Baseline{" "}
								<input
									required
									maxLength={1000}
									value={baseline}
									onChange={(event) => setBaseline(event.target.value)}
								/>
							</label>
							<label>
								Evaluation metric{" "}
								<input
									required
									maxLength={1000}
									value={metric}
									onChange={(event) => setMetric(event.target.value)}
								/>
							</label>
						</>
					)}
					<div className="modal-actions">
						<button type="button" className="ghost-button" onClick={onClose}>
							Cancel
						</button>
						<button
							type="submit"
							className="primary-button"
							disabled={!chosen.length || !gapId}
						>
							Import {chosen.length || ""}{" "}
							{chosen.length === 1 ? "run" : "runs"}
						</button>
					</div>
				</form>
			</div>
		</div>
	);
}
