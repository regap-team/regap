"use client";

import {
	CheckCircle2,
	ChevronLeft,
	ChevronRight,
	FileUp,
	ImageOff,
	Plus,
	Trash2,
	X,
} from "lucide-react";
import {
	type ChangeEvent,
	type FormEvent,
	type KeyboardEvent,
	useEffect,
	useRef,
	useState,
} from "react";
import { useModalFocus } from "@/hooks/use-modal-focus";
import { crispImageUrl } from "@/lib/crisp-image";
import {
	type ConditionOutcome,
	type Experiment,
	type ExperimentResult,
	MAX_HEATMAP_DATA_URL_LENGTH,
	MAX_RESULTS_PER_EXPERIMENT,
	parseResultsFile,
	predictionFlipped,
	summarizeResults,
} from "@/lib/research-data";
import {
	formatEpsilon,
	parseEpsilon,
	resultsFromFile,
} from "@/lib/results-import";

const HEATMAP_MAX_SIDE = 256;

const percent = (value: number) => `${(value * 100).toFixed(1)}%`;

function signedPoints(value: number) {
	const points = value * 100;
	return `${points > 0 ? "+" : points < 0 ? "−" : "±"}${Math.abs(points).toFixed(1)} pts`;
}

export { formatEpsilon, parseEpsilon } from "@/lib/results-import";

/** Downscale an uploaded heatmap so dozens of results still fit in localStorage. */
async function heatmapToDataUrl(file: File): Promise<string> {
	if (!file.type.startsWith("image/"))
		throw new Error("Choose a PNG, JPEG or WebP image.");
	const bitmap = await createImageBitmap(file);
	const scale = Math.min(
		1,
		HEATMAP_MAX_SIDE / Math.max(bitmap.width, bitmap.height),
	);
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(1, Math.round(bitmap.width * scale));
	canvas.height = Math.max(1, Math.round(bitmap.height * scale));
	const context = canvas.getContext("2d");
	if (!context) throw new Error("This browser cannot process images.");
	// CIFAR-10 inputs are 32×32: keep pixels crisp when they are scaled.
	context.imageSmoothingEnabled = scale < 1;
	context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	bitmap.close();
	for (const [type, quality] of [
		["image/webp", 0.9],
		["image/jpeg", 0.85],
		["image/jpeg", 0.6],
	] as const) {
		const url = canvas.toDataURL(type, quality);
		if (url.length <= MAX_HEATMAP_DATA_URL_LENGTH) return url;
	}
	throw new Error("This image is too detailed to store. Try a smaller export.");
}

/**
 * Draws a small experiment image with hard pixel edges. Images that were
 * stored as a blocky JPEG upscale are first averaged back to their native
 * resolution (32×32 for CIFAR-10), which removes the compression smear.
 */
function CrispImage({ src, alt }: { src: string; alt: string }) {
	const [resolved, setResolved] = useState<{ src: string; url: string }>();
	useEffect(() => {
		let active = true;
		crispImageUrl(src).then((url) => {
			if (active) setResolved({ src, url });
		});
		return () => {
			active = false;
		};
	}, [src]);
	const ready = resolved?.src === src;
	return (
		// biome-ignore lint/performance/noImgElement: local data URL, no optimisation possible
		<img
			src={ready ? resolved.url : src}
			alt={alt}
			className={ready ? "is-crisp" : undefined}
			decoding="async"
		/>
	);
}

function ConditionFigure({
	label,
	caption,
	outcome,
	sampleId,
	trueLabel,
	variant,
}: {
	label: string;
	caption: string;
	outcome: ConditionOutcome;
	sampleId: string;
	trueLabel: string;
	variant: "original" | "perturbed";
}) {
	const correct =
		outcome.predictedLabel.trim().toLowerCase() ===
		trueLabel.trim().toLowerCase();
	return (
		<figure className={`result-condition result-condition--${variant}`}>
			<div className="result-condition-label">
				<span>{label}</span>
				<span
					className={`result-correctness ${correct ? "is-correct" : "is-wrong"}`}
				>
					{correct ? "Correct" : "Misclassified"}
				</span>
			</div>
			{outcome.image ? (
				// The input itself beside its heatmap: the reader sees that the
				// perturbation is invisible while the explanation barely moves.
				<div className="result-heatmap result-heatmap--pair">
					<span className="result-tile">
						<CrispImage
							src={outcome.image}
							alt={`${label} input ${sampleId}, true class ${trueLabel}, as the model sees it`}
						/>
						<span className="result-tile-label">Input</span>
					</span>
					<span className="result-tile">
						{outcome.heatmap ? (
							<CrispImage
								src={outcome.heatmap}
								alt={`Grad-CAM heatmap for ${sampleId}, ${label.toLowerCase()} input, true class ${trueLabel}, predicted ${outcome.predictedLabel}`}
							/>
						) : (
							<span className="result-heatmap-empty">
								<ImageOff size={22} aria-hidden="true" />
								No heatmap
							</span>
						)}
						<span className="result-tile-label">Grad-CAM</span>
					</span>
				</div>
			) : (
				<div className="result-heatmap">
					{outcome.heatmap ? (
						<CrispImage
							src={outcome.heatmap}
							alt={`Grad-CAM heatmap for ${sampleId}, ${label.toLowerCase()} input, true class ${trueLabel}, predicted ${outcome.predictedLabel}`}
						/>
					) : (
						<span className="result-heatmap-empty">
							<ImageOff size={22} aria-hidden="true" />
							No heatmap attached
						</span>
					)}
				</div>
			)}
			<figcaption>
				<span className="result-figure-caption">{caption}</span>
				<span className="result-class-labels">
					<span className="result-class">
						<span>True class</span>
						<strong>{trueLabel}</strong>
					</span>
					<span className="result-class-arrow" aria-hidden="true">
						→
					</span>
					<span
						className={`result-class result-class--predicted ${correct ? "is-correct" : "is-wrong"}`}
					>
						<span>Predicted</span>
						<strong>{outcome.predictedLabel}</strong>
					</span>
				</span>
				<span className="result-confidence">
					<span>Confidence</span>
					<strong>{percent(outcome.confidence)}</strong>
				</span>
				<span className="result-confidence-bar" aria-hidden="true">
					<span style={{ width: `${outcome.confidence * 100}%` }} />
				</span>
			</figcaption>
		</figure>
	);
}

export function ExperimentResults({
	experiment,
	onAddResult,
	onImportResults,
	onRemoveResult,
}: {
	experiment: Experiment;
	onAddResult: (experimentId: string, result: ExperimentResult) => boolean;
	onImportResults: (
		experimentId: string,
		results: ExperimentResult[],
		source?: string,
	) => boolean;
	onRemoveResult: (experimentId: string, resultId: string) => void;
}) {
	const results = experiment.results ?? [];
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [showDialog, setShowDialog] = useState(false);
	const [filter, setFilter] = useState<"all" | "changed" | "unchanged">("all");
	const changedCount = results.filter(predictionFlipped).length;
	const visible =
		filter === "all"
			? results
			: results.filter(
					(result) => predictionFlipped(result) === (filter === "changed"),
				);
	const selected =
		visible.find((result) => result.id === selectedId) ??
		visible[0] ??
		results.find((result) => result.id === selectedId) ??
		results[0];
	const position = selected ? visible.indexOf(selected) : -1;
	const samplesRef = useRef<HTMLFieldSetElement>(null);
	const selectedSampleId = selected?.id;

	// On narrow screens the sample chips are one scrolling row: keep the
	// current sample in view without moving the page.
	useEffect(() => {
		const row = samplesRef.current;
		if (!row || !selectedSampleId || row.scrollWidth <= row.clientWidth) return;
		const chip = row.querySelector<HTMLElement>('[aria-pressed="true"]');
		if (!chip) return;
		const left = chip.offsetLeft - row.offsetLeft;
		if (
			left < row.scrollLeft ||
			left + chip.offsetWidth > row.scrollLeft + row.clientWidth
		)
			row.scrollTo({ left: Math.max(0, left - 24), behavior: "smooth" });
	}, [selectedSampleId]);

	function step(offset: number) {
		if (visible.length === 0) return;
		const next =
			visible[
				(Math.max(position, 0) + offset + visible.length) % visible.length
			];
		if (next) setSelectedId(next.id);
	}

	function onSampleKey(event: KeyboardEvent<HTMLElement>) {
		if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
		event.preventDefault();
		step(event.key === "ArrowRight" ? 1 : -1);
	}
	const summary = summarizeResults(results);
	const full = results.length >= MAX_RESULTS_PER_EXPERIMENT;
	const fileInputRef = useRef<HTMLInputElement>(null);
	const [importStatus, setImportStatus] = useState<{
		kind: "ok" | "error";
		text: string;
	} | null>(null);

	async function importResultsFile(event: ChangeEvent<HTMLInputElement>) {
		const files = [...(event.target.files ?? [])];
		event.target.value = "";
		if (files.length === 0) return;
		const names = files.map((file) => file.name).join(", ");
		try {
			if (files.some((file) => file.size > 20_000_000))
				throw new Error("One of these files is too large.");
			const all: ExperimentResult[] = [];
			for (const file of files)
				all.push(...resultsFromFile(file.name, await file.text()));
			const unique = [
				...new Map(all.map((result) => [result.id, result])).values(),
			];
			const parsed = parseResultsFile(unique, results);
			if (parsed.results.length === 0) {
				setImportStatus({
					kind: "ok",
					text: `All ${parsed.skipped} results in ${names} are already recorded.`,
				});
				return;
			}
			if (!onImportResults(experiment.id, parsed.results, names))
				throw new Error(
					"These results do not fit in this browser's storage. Remove some results or use smaller heatmaps.",
				);
			setSelectedId(parsed.results[0]?.id ?? null);
			setImportStatus({
				kind: "ok",
				text: `Imported ${parsed.results.length} result${parsed.results.length === 1 ? "" : "s"} from ${names}${parsed.skipped ? ` (${parsed.skipped} already recorded)` : ""}.`,
			});
		} catch (error) {
			setImportStatus({
				kind: "error",
				text:
					error instanceof Error
						? error.message
						: "This file could not be imported.",
			});
		}
	}

	return (
		<section
			className="result-panel"
			aria-labelledby={`results-${experiment.id}`}
		>
			<div className="result-panel-head">
				<div>
					<span className="result-kicker">RESULTS</span>
					<h3 id={`results-${experiment.id}`}>Original vs. perturbed</h3>
				</div>
				<button
					type="button"
					className="ghost-button result-add"
					onClick={() => setShowDialog(true)}
					disabled={full}
					title={
						full
							? `Each experiment holds up to ${MAX_RESULTS_PER_EXPERIMENT} results.`
							: undefined
					}
				>
					<Plus size={15} /> Record result
				</button>
				<button
					type="button"
					className="ghost-button result-add"
					onClick={() => fileInputRef.current?.click()}
					disabled={full}
					title="Append results from experiment script output: JSON results or a CSV with one row per sample"
				>
					<FileUp size={15} /> Import results
				</button>
				<input
					ref={fileInputRef}
					type="file"
					accept="application/json,.json,text/csv,.csv"
					multiple
					className="sr-only"
					tabIndex={-1}
					aria-label="Results file to import"
					onChange={importResultsFile}
				/>
			</div>
			{importStatus && (
				<p
					className={
						importStatus.kind === "error"
							? "research-error"
							: "result-import-status"
					}
					role={importStatus.kind === "error" ? "alert" : "status"}
				>
					{importStatus.text}
				</p>
			)}

			{!selected ? (
				<p className="result-empty">
					No results recorded yet. Add a sample's prediction, confidence and
					Grad-CAM heatmap for the clean and perturbed input to compare them
					side by side.
				</p>
			) : (
				<>
					<dl className="result-summary">
						<div>
							<dt>Samples</dt>
							<dd>{summary.samples}</dd>
						</div>
						<div>
							<dt>Prediction changed</dt>
							<dd>{percent(summary.flipRate)}</dd>
						</div>
						<div>
							<dt>Mean confidence shift</dt>
							<dd>{signedPoints(summary.meanConfidenceShift)}</dd>
						</div>
						<div>
							<dt>
								Mean heatmap similarity
								{summary.similarityMetric
									? ` (${summary.similarityMetric})`
									: ""}
							</dt>
							<dd>
								{summary.meanSimilarity === null
									? "—"
									: summary.meanSimilarity.toFixed(3)}
							</dd>
						</div>
					</dl>

					{results.length > 1 && (
						<div className="result-browser">
							<fieldset className="result-filter">
								<legend className="sr-only">Filter samples</legend>
								{(
									[
										["all", "All", results.length],
										["changed", "Prediction changed", changedCount],
										["unchanged", "Unchanged", results.length - changedCount],
									] as const
								).map(([value, label, count]) => (
									<button
										key={value}
										type="button"
										aria-pressed={filter === value}
										disabled={count === 0}
										onClick={() => setFilter(value)}
									>
										{label} <span className="result-filter-count">{count}</span>
									</button>
								))}
							</fieldset>
							<div className="result-stepper">
								<button
									type="button"
									className="icon-button"
									aria-label="Previous sample"
									onClick={() => step(-1)}
									disabled={visible.length < 2}
								>
									<ChevronLeft size={16} />
								</button>
								<span aria-live="polite">
									{position >= 0
										? `${position + 1} of ${visible.length}`
										: `— of ${visible.length}`}
								</span>
								<button
									type="button"
									className="icon-button"
									aria-label="Next sample"
									onClick={() => step(1)}
									disabled={visible.length < 2}
								>
									<ChevronRight size={16} />
								</button>
							</div>
						</div>
					)}

					{results.length > 1 && (
						<fieldset
							ref={samplesRef}
							className="result-samples"
							onKeyDown={onSampleKey}
						>
							<legend className="sr-only">
								Choose a sample to compare (arrow keys move between samples)
							</legend>
							{visible.map((result) => (
								<button
									key={result.id}
									type="button"
									aria-pressed={result.id === selected.id}
									className={predictionFlipped(result) ? "is-flipped" : ""}
									onClick={() => setSelectedId(result.id)}
								>
									{result.sampleId}
								</button>
							))}
						</fieldset>
					)}

					<div className="result-meta">
						<span>
							<em>Sample</em> {selected.sampleId}
						</span>
						<span>
							<em>True label</em> {selected.trueLabel}
						</span>
						<span>
							<em>Attack</em> {selected.attack}, ε ={" "}
							{formatEpsilon(selected.epsilon)}
						</span>
					</div>

					<div
						className={`result-stage ${selected.original.image || selected.perturbed.image ? "result-stage--with-images" : ""}`}
					>
						<div className="result-compare">
							<ConditionFigure
								variant="original"
								label="Original"
								caption="(a) Clean input"
								outcome={selected.original}
								sampleId={selected.sampleId}
								trueLabel={selected.trueLabel}
							/>
							<ConditionFigure
								variant="perturbed"
								label="Perturbed"
								caption={`(b) ${selected.attack}, ε = ${formatEpsilon(selected.epsilon)}`}
								outcome={selected.perturbed}
								sampleId={selected.sampleId}
								trueLabel={selected.trueLabel}
							/>
							{(selected.original.heatmap || selected.perturbed.heatmap) && (
								<p className="result-heatmap-scale">
									<span>Overlay colour: Grad-CAM attention</span>
									<span className="result-heatmap-scale-range">
										<span>low</span>
										<span
											className="result-heatmap-scale-bar"
											aria-hidden="true"
										/>
										<span>high</span>
									</span>
								</p>
							)}
						</div>

						<aside className="result-insight" aria-label="What changed">
							<span className="result-kicker">WHAT CHANGED</span>
							<p
								className={`result-verdict-flag result-insight-verdict ${predictionFlipped(selected) ? "is-flipped" : ""}`}
							>
								{predictionFlipped(selected)
									? `Prediction changed: ${selected.original.predictedLabel} → ${selected.perturbed.predictedLabel}`
									: "Prediction unchanged"}
							</p>
							<dl className="result-insight-list">
								<div>
									<dt>Confidence</dt>
									<dd>
										{percent(selected.original.confidence)} →{" "}
										{percent(selected.perturbed.confidence)}
										<small>
											{signedPoints(
												selected.perturbed.confidence -
													selected.original.confidence,
											)}
										</small>
									</dd>
								</div>
								{selected.similarity && (
									<div>
										<dt>Heatmap similarity ({selected.similarity.metric})</dt>
										<dd>
											{selected.similarity.value.toFixed(3)}
											<span
												className="result-similarity-track"
												aria-hidden="true"
											>
												<span
													className="result-similarity-fill"
													style={{
														width: `${Math.max(0, Math.min(1, selected.similarity.value)) * 100}%`,
													}}
												/>
											</span>
										</dd>
									</div>
								)}
								{summary.meanSimilarity !== null && selected.similarity && (
									<div>
										<dt>Versus this experiment's mean</dt>
										<dd>
											{selected.similarity.value >= summary.meanSimilarity
												? "Above"
												: "Below"}{" "}
											mean ({summary.meanSimilarity.toFixed(3)})
										</dd>
									</div>
								)}
							</dl>
						</aside>
					</div>

					{selected.notes.trim() && (
						<p className="result-notes">{selected.notes}</p>
					)}
					<div className="result-footer">
						<time dateTime={selected.recordedAt}>
							Recorded {new Date(selected.recordedAt).toLocaleString()}
						</time>
						<button
							type="button"
							className="icon-button experiment-delete"
							aria-label={`Delete result ${selected.sampleId}`}
							onClick={() => {
								if (
									!window.confirm(`Delete the result for ${selected.sampleId}?`)
								)
									return;
								onRemoveResult(experiment.id, selected.id);
								setSelectedId(null);
							}}
						>
							<Trash2 size={15} />
						</button>
					</div>
				</>
			)}

			{showDialog && (
				<RecordResultDialog
					experimentTitle={experiment.title}
					onClose={() => setShowDialog(false)}
					onSave={(result) => {
						if (!onAddResult(experiment.id, result)) return false;
						setSelectedId(result.id);
						setShowDialog(false);
						return true;
					}}
				/>
			)}
		</section>
	);
}

type ConditionDraft = { label: string; confidence: string; heatmap?: string };

function RecordResultDialog({
	experimentTitle,
	onClose,
	onSave,
}: {
	experimentTitle: string;
	onClose: () => void;
	onSave: (result: ExperimentResult) => boolean;
}) {
	const dialogRef = useModalFocus<HTMLDivElement>(onClose);
	const [sampleId, setSampleId] = useState("");
	const [trueLabel, setTrueLabel] = useState("");
	const [attack, setAttack] = useState("FGSM");
	const [epsilon, setEpsilon] = useState("8/255");
	const [original, setOriginal] = useState<ConditionDraft>({
		label: "",
		confidence: "",
	});
	const [perturbed, setPerturbed] = useState<ConditionDraft>({
		label: "",
		confidence: "",
	});
	const [similarityMetric, setSimilarityMetric] = useState("");
	const [similarityValue, setSimilarityValue] = useState("");
	const [notes, setNotes] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	async function attachHeatmap(
		file: File | undefined,
		update: (heatmap: string | undefined) => void,
	) {
		if (!file) return;
		setError(null);
		setBusy(true);
		try {
			update(await heatmapToDataUrl(file));
		} catch (cause) {
			setError(
				cause instanceof Error ? cause.message : "Could not read this image.",
			);
		} finally {
			setBusy(false);
		}
	}

	function outcome(draft: ConditionDraft, name: string): ConditionOutcome {
		const confidence = Number(draft.confidence) / 100;
		if (!draft.label.trim()) throw new Error(`Enter the ${name} prediction.`);
		if (!draft.confidence.trim() || !(confidence >= 0 && confidence <= 1))
			throw new Error(`Enter the ${name} confidence as 0–100%.`);
		return {
			predictedLabel: draft.label.trim(),
			confidence,
			...(draft.heatmap ? { heatmap: draft.heatmap } : {}),
		};
	}

	function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		setError(null);
		try {
			const eps = parseEpsilon(epsilon);
			if (eps === null)
				throw new Error("Enter ε as a fraction such as 8/255 or a decimal.");
			const hasMetric = similarityMetric.trim().length > 0;
			const hasValue = similarityValue.trim().length > 0;
			if (hasMetric !== hasValue)
				throw new Error(
					"Enter both a similarity metric and its value, or leave both empty.",
				);
			const score = Number(similarityValue);
			if (hasValue && !Number.isFinite(score))
				throw new Error("The similarity value must be a number.");
			const result: ExperimentResult = {
				id: `result-${crypto.randomUUID()}`,
				sampleId: sampleId.trim(),
				trueLabel: trueLabel.trim(),
				attack: attack.trim(),
				epsilon: eps,
				original: outcome(original, "original"),
				perturbed: outcome(perturbed, "perturbed"),
				...(hasMetric
					? { similarity: { metric: similarityMetric.trim(), value: score } }
					: {}),
				notes: notes.trim(),
				recordedAt: new Date().toISOString(),
			};
			if (!result.sampleId || !result.trueLabel || !result.attack)
				throw new Error("Enter the sample, its true label and the attack.");
			if (!onSave(result))
				setError(
					"Browser storage is nearly full. Export your workspace or remove heatmaps before adding more.",
				);
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : "Check the fields.");
		}
	}

	function conditionFields(
		name: "original" | "perturbed",
		draft: ConditionDraft,
		setDraft: (update: (previous: ConditionDraft) => ConditionDraft) => void,
	) {
		const title = name === "original" ? "Original input" : "Perturbed input";
		return (
			<fieldset className="result-form-condition">
				<legend>{title}</legend>
				<label>
					Predicted label
					<input
						required
						maxLength={120}
						value={draft.label}
						onChange={(event) =>
							setDraft((previous) => ({
								...previous,
								label: event.target.value,
							}))
						}
						placeholder={name === "original" ? "e.g. cat" : "e.g. dog"}
					/>
				</label>
				<label>
					Confidence (%)
					<input
						required
						type="number"
						inputMode="decimal"
						min={0}
						max={100}
						step="any"
						value={draft.confidence}
						onChange={(event) =>
							setDraft((previous) => ({
								...previous,
								confidence: event.target.value,
							}))
						}
						placeholder="e.g. 92.4"
					/>
				</label>
				<label>
					Grad-CAM heatmap (optional)
					<input
						type="file"
						accept="image/png,image/jpeg,image/webp"
						onChange={(event) =>
							attachHeatmap(event.target.files?.[0], (heatmap) =>
								setDraft((previous) => ({ ...previous, heatmap })),
							)
						}
					/>
				</label>
				{draft.heatmap && (
					<div className="result-form-preview">
						{/* biome-ignore lint/performance/noImgElement: local data URL preview */}
						<img src={draft.heatmap} alt={`${title} heatmap preview`} />
						<button
							type="button"
							className="ghost-button"
							onClick={() =>
								setDraft((previous) => ({ ...previous, heatmap: undefined }))
							}
						>
							Remove image
						</button>
					</div>
				)}
			</fieldset>
		);
	}

	return (
		<div className="modal-backdrop">
			<button
				type="button"
				className="modal-dismiss"
				aria-label="Close result dialog backdrop"
				onClick={onClose}
			/>
			<div
				ref={dialogRef}
				className="workspace-modal result-modal"
				role="dialog"
				aria-modal="true"
				aria-labelledby="result-heading"
			>
				<div className="modal-head">
					<div>
						<span className="eyebrow">LOG AN OUTCOME</span>
						<h2 id="result-heading">Record experiment result</h2>
					</div>
					<button
						type="button"
						className="icon-button"
						aria-label="Close result dialog"
						onClick={onClose}
					>
						<X size={20} />
					</button>
				</div>
				<p className="modal-intro">
					For <strong>{experimentTitle}</strong>: record what the classifier
					predicted on one clean sample and on its adversarially perturbed copy.
					Heatmaps are downscaled and kept in this browser.
				</p>
				<form className="workspace-form" onSubmit={submit} noValidate>
					<div className="result-form-row">
						<label>
							Sample ID
							<input
								required
								maxLength={200}
								value={sampleId}
								onChange={(event) => setSampleId(event.target.value)}
								placeholder="e.g. CIFAR-10 test #1042"
							/>
						</label>
						<label>
							True label
							<input
								required
								maxLength={120}
								value={trueLabel}
								onChange={(event) => setTrueLabel(event.target.value)}
								placeholder="e.g. cat"
							/>
						</label>
					</div>
					<div className="result-form-row">
						<label>
							Attack
							<input
								required
								maxLength={80}
								value={attack}
								onChange={(event) => setAttack(event.target.value)}
							/>
						</label>
						<label>
							ε (L∞ budget)
							<input
								required
								value={epsilon}
								onChange={(event) => setEpsilon(event.target.value)}
								placeholder="8/255"
							/>
						</label>
					</div>
					<div className="result-form-conditions">
						{conditionFields("original", original, setOriginal)}
						{conditionFields("perturbed", perturbed, setPerturbed)}
					</div>
					<div className="result-form-row">
						<label>
							Heatmap similarity metric (optional)
							<input
								maxLength={80}
								value={similarityMetric}
								onChange={(event) => setSimilarityMetric(event.target.value)}
								placeholder="e.g. SSIM, Spearman ρ, top-k IoU"
							/>
						</label>
						<label>
							Similarity value
							<input
								type="number"
								inputMode="decimal"
								step="any"
								value={similarityValue}
								onChange={(event) => setSimilarityValue(event.target.value)}
								placeholder="e.g. 0.87"
							/>
						</label>
					</div>
					<label>
						Notes
						<textarea
							rows={2}
							maxLength={3000}
							value={notes}
							onChange={(event) => setNotes(event.target.value)}
							placeholder="Does the perturbed heatmap still look plausible? Where did attention shift?"
						/>
					</label>
					{error && (
						<p className="research-error" role="alert">
							{error}
						</p>
					)}
					<div className="modal-actions">
						<button type="button" className="ghost-button" onClick={onClose}>
							Cancel
						</button>
						<button type="submit" className="primary-button" disabled={busy}>
							<CheckCircle2 size={17} /> Save result
						</button>
					</div>
				</form>
			</div>
		</div>
	);
}
