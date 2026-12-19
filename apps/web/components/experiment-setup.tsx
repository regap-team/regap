"use client";

import { Check, Copy, FileUp, Pencil } from "lucide-react";
import { type ChangeEvent, type FormEvent, useRef, useState } from "react";
import {
	changedSetupFields,
	type ExperimentSetup,
	inlineLabel,
	SETUP_FIELDS,
	SETUP_GROUPS,
	type SetupFieldId,
	setupCompleteness,
	setupFromForm,
	setupFromMetrics,
} from "@/lib/experiment-setup";
import type { Experiment } from "@/lib/research-data";
import { epsilonSummary } from "@/lib/results-import";
import { setupLatex, setupMarkdown } from "@/lib/setup-export";

type Status = { kind: "ok" | "error"; text: string };

/** Hashes are shown on one line and shortened; the full value is in the tooltip. */
const isHash = (value: string) => /^(?:sha\d+:)?[0-9a-f]{16,}$/i.test(value);

const EDITED = "edited by hand";

function formValues(setup: ExperimentSetup | undefined) {
	const values: Partial<Record<SetupFieldId, string>> = {};
	for (const field of SETUP_FIELDS) values[field.id] = setup?.[field.id] ?? "";
	return values;
}

function editSummary(labels: string[]) {
	if (labels.length > 4) return `Edited run setup (${labels.length} items)`;
	return `Edited run setup: ${labels.map(inlineLabel).join(", ")}`;
}

function downloadText(text: string, filename: string) {
	const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
	const link = document.createElement("a");
	link.href = url;
	link.download = filename;
	link.click();
	window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * Reproducibility card for one experiment: what a reader needs to repeat the
 * run, a completeness score, and Markdown or LaTeX tables to paste into a
 * README or a paper's appendix.
 */
export function ExperimentSetupCard({
	experiment,
	onSave,
}: {
	experiment: Experiment;
	onSave: (
		experimentId: string,
		setup: ExperimentSetup,
		summary: string,
	) => void;
}) {
	const setup = experiment.setup;
	const score = setupCompleteness(setup);
	const [editing, setEditing] = useState(false);
	const [form, setForm] = useState(() => formValues(setup));
	const [status, setStatus] = useState<Status | null>(null);
	const fileRef = useRef<HTMLInputElement>(null);
	const headingId = `setup-${experiment.id}`;
	const complete = score.missing.length === 0;

	function startEditing() {
		setForm(formValues(setup));
		setStatus(null);
		setEditing(true);
	}

	function save(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const previousSource = setup?.source;
		const draft = setupFromForm(form, { source: previousSource });
		const changed = changedSetupFields(setup, draft);
		setEditing(false);
		if (changed.length === 0) return;
		const source = !previousSource
			? "Entered by hand"
			: previousSource.endsWith(EDITED) || previousSource === "Entered by hand"
				? previousSource
				: `${previousSource}, then ${EDITED}`;
		onSave(
			experiment.id,
			setupFromForm(form, { source }),
			editSummary(changed),
		);
		setStatus({ kind: "ok", text: "Saved the run setup." });
	}

	async function importMetrics(event: ChangeEvent<HTMLInputElement>) {
		const file = event.target.files?.[0];
		event.target.value = "";
		if (!file) return;
		try {
			if (file.size > 5_000_000)
				throw new Error(`${file.name} is too large for a metrics file.`);
			let json: unknown;
			try {
				json = JSON.parse(await file.text());
			} catch {
				throw new Error(`${file.name} is not a JSON file.`);
			}
			const imported = setupFromMetrics(json, {
				existing: setup,
				epsilon: epsilonSummary(experiment.results ?? []),
				fileName: file.name,
			});
			if (setup && changedSetupFields(setup, imported.setup).length === 0) {
				setStatus({
					kind: "ok",
					text: `Everything in ${file.name} is already recorded.`,
				});
				return;
			}
			onSave(
				experiment.id,
				imported.setup,
				`Filled run setup from ${file.name}`,
			);
			setEditing(false);
			const after = setupCompleteness(imported.setup);
			setStatus({
				kind: "ok",
				text: `Filled ${imported.filled.length} item${imported.filled.length === 1 ? "" : "s"} from ${file.name}.${
					after.missing.length
						? ` Still missing: ${after.missing.map((field) => inlineLabel(field.label)).join(", ")}.`
						: " Every required item is recorded."
				}`,
			});
		} catch (error) {
			setStatus({
				kind: "error",
				text:
					error instanceof Error
						? error.message
						: "This file could not be read.",
			});
		}
	}

	async function copy(format: "markdown" | "latex") {
		const text =
			format === "markdown"
				? setupMarkdown(setup, { title: experiment.title })
				: setupLatex(experiment, setup);
		try {
			await navigator.clipboard.writeText(text);
			setStatus({
				kind: "ok",
				text:
					format === "markdown"
						? "Copied the Markdown table. Paste it into a README or notebook."
						: "Copied the LaTeX table. It needs \\usepackage{booktabs} in the preamble.",
			});
		} catch {
			const name = experiment.id.replace(/^experiment-/, "");
			downloadText(
				text,
				`${name}-reproducibility.${format === "markdown" ? "md" : "tex"}`,
			);
			setStatus({
				kind: "ok",
				text: "The clipboard is blocked here, so the table was downloaded instead.",
			});
		}
	}

	return (
		<section className="setup-panel" aria-labelledby={headingId}>
			<div className="result-panel-head">
				<div>
					<span className="result-kicker">REPRODUCIBILITY</span>
					<h3 id={headingId}>Run setup</h3>
				</div>
				<div className="setup-actions">
					<button
						type="button"
						className="ghost-button result-add"
						onClick={() => fileRef.current?.click()}
						title="Read the setup block of an experiment script's metrics.json"
					>
						<FileUp size={15} /> Fill from metrics.json
					</button>
					{!editing && (
						<button
							type="button"
							className="ghost-button result-add"
							onClick={startEditing}
						>
							<Pencil size={14} /> {setup ? "Edit setup" : "Add by hand"}
						</button>
					)}
				</div>
				<input
					ref={fileRef}
					type="file"
					accept="application/json,.json"
					className="sr-only"
					tabIndex={-1}
					aria-label="metrics.json to fill the run setup from"
					onChange={importMetrics}
				/>
			</div>

			<div className={`setup-score ${complete ? "is-complete" : ""}`}>
				<div className="setup-meter" aria-hidden="true">
					<span
						style={{ width: `${(score.recorded / score.required) * 100}%` }}
					/>
				</div>
				<p>
					<strong>
						{score.recorded} of {score.required}
					</strong>{" "}
					required items recorded
					{complete ? (
						<span className="setup-complete">
							<Check size={13} /> Complete
						</span>
					) : (
						<span className="setup-missing">
							Missing:{" "}
							{score.missing
								.map((field) => inlineLabel(field.label))
								.join(", ")}
						</span>
					)}
				</p>
			</div>

			{status && (
				<p
					className={
						status.kind === "error" ? "research-error" : "result-import-status"
					}
					role={status.kind === "error" ? "alert" : "status"}
				>
					{status.text}
				</p>
			)}

			{editing ? (
				<form className="workspace-form setup-form" onSubmit={save}>
					{SETUP_GROUPS.map((group) => (
						<fieldset key={group}>
							<legend>{group}</legend>
							<div className="result-form-row">
								{SETUP_FIELDS.filter((field) => field.group === group).map(
									(field) => (
										<label key={field.id}>
											<span>
												{field.label}
												{!field.required && (
													<span className="setup-optional"> (optional)</span>
												)}
											</span>
											<input
												value={form[field.id] ?? ""}
												maxLength={field.maxLength}
												placeholder={field.example}
												className={field.mono ? "setup-mono" : undefined}
												spellCheck={!field.mono}
												onChange={(event) =>
													setForm((previous) => ({
														...previous,
														[field.id]: event.target.value,
													}))
												}
											/>
										</label>
									),
								)}
							</div>
						</fieldset>
					))}
					<div className="setup-form-actions">
						<button
							type="button"
							className="ghost-button"
							onClick={() => setEditing(false)}
						>
							Cancel
						</button>
						<button type="submit" className="primary-button">
							Save setup
						</button>
					</div>
				</form>
			) : setup ? (
				<div className="setup-grid">
					{SETUP_GROUPS.map((group) => (
						<div key={group} className="setup-group">
							<h4>{group}</h4>
							<dl>
								{SETUP_FIELDS.filter((field) => field.group === group).map(
									(field) => {
										const value = setup[field.id];
										return (
											<div key={field.id}>
												<dt>{field.label}</dt>
												<dd
													className={
														!value
															? "setup-empty"
															: field.mono
																? `setup-mono${isHash(value) ? " setup-hash" : ""}`
																: undefined
													}
													title={value && isHash(value) ? value : undefined}
												>
													{value ?? (field.required ? "Not recorded" : "None")}
												</dd>
											</div>
										);
									},
								)}
							</dl>
						</div>
					))}
				</div>
			) : (
				<p className="result-empty">
					Record how this run was produced so someone else can repeat it: the
					data subset, model checkpoint, attack budget, explainer, seed, code
					commit, software and hardware. Fill it from your script&apos;s
					metrics.json or add it by hand.
				</p>
			)}

			{!editing && (
				<div className="setup-footer">
					<span>{setup?.source ? `Source: ${setup.source}` : null}</span>
					<div className="setup-exports">
						<span>Copy as</span>
						<button
							type="button"
							className="ghost-button result-add"
							onClick={() => copy("markdown")}
						>
							<Copy size={13} /> Markdown
						</button>
						<button
							type="button"
							className="ghost-button result-add"
							onClick={() => copy("latex")}
						>
							<Copy size={13} /> LaTeX
						</button>
					</div>
				</div>
			)}
		</section>
	);
}
