"use client";

import {
	CheckCircle2,
	ChevronLeft,
	ChevronRight,
	FileUp,
	Loader2,
	Quote,
	SearchCheck,
	Trash2,
	TriangleAlert,
	X,
	ZoomIn,
	ZoomOut,
} from "lucide-react";
import type { PDFDocumentProxy, RenderTask, TextLayer } from "pdfjs-dist";
import {
	type ChangeEvent,
	type FormEvent,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import { useModalFocus } from "@/hooks/use-modal-focus";
import {
	deletePdf,
	loadPdf,
	MAX_PDF_BYTES,
	type StoredPdf,
	savePdf,
} from "@/lib/pdf-store";
import { downloadPdf, pdfApi, uploadPdf } from "@/lib/pdf-sync";
import { enableTextSelection } from "@/lib/pdf-text-selection";
import {
	dehyphenate,
	findQuote,
	type PageText,
	pageLocation,
	type QuoteMatch,
} from "@/lib/quote-match";
import type { Evidence, Paper } from "@/lib/research-models";
import { MAX_SHARED_PDF_BYTES, type SharedPdf } from "@/lib/shared-pdfs";

type PdfJs = typeof import("pdfjs-dist");

let pdfjsPromise: Promise<PdfJs> | null = null;
function loadPdfJs() {
	pdfjsPromise ??= import("pdfjs-dist").then((pdfjs) => {
		pdfjs.GlobalWorkerOptions.workerSrc = new URL(
			"pdfjs-dist/build/pdf.worker.min.mjs",
			import.meta.url,
		).toString();
		return pdfjs;
	});
	return pdfjsPromise;
}

type CheckState =
	| { status: "pending" }
	| { status: "found"; match: QuoteMatch; location: string }
	| { status: "missing" };

export function PdfReader({
	paper,
	team,
	onAddEvidence,
	onVerifyEvidence,
	onClose,
}: {
	paper: Paper;
	/** The linked team workspace; its members share PDFs. */
	team?: { id: string; name: string } | null;
	onAddEvidence: (evidence: Evidence) => void;
	onVerifyEvidence: (evidenceId: string) => void;
	onClose: () => void;
}) {
	const teamId = team?.id ?? null;
	const dialogRef = useModalFocus<HTMLDivElement>(onClose);
	const fileRef = useRef<HTMLInputElement>(null);
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const textRef = useRef<HTMLDivElement>(null);
	const pageRef = useRef<HTMLDivElement>(null);
	const renderTask = useRef<RenderTask | null>(null);
	const textTask = useRef<TextLayer | null>(null);

	const [stored, setStored] = useState<StoredPdf | null>(null);
	const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
	const [labels, setLabels] = useState<(string | null)[] | null>(null);
	const [pageNumber, setPageNumber] = useState(1);
	const [scale, setScale] = useState(1.25);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [pageTexts, setPageTexts] = useState<PageText[] | null>(null);
	const [checks, setChecks] = useState<Record<string, CheckState>>({});

	const [selection, setSelection] = useState<{
		quote: string;
		page: number;
	} | null>(null);
	const [kind, setKind] = useState<Evidence["kind"]>("claim");
	const [note, setNote] = useState("");
	const [location, setLocation] = useState("");
	const [savedMessage, setSavedMessage] = useState<string | null>(null);
	const [teamStatus, setTeamStatus] = useState<string | null>(null);
	const [newerShared, setNewerShared] = useState<SharedPdf | null>(null);

	const firstPrintedPage = stored?.firstPrintedPage;
	const locate = useCallback(
		(page: number) => pageLocation(page, { labels, firstPrintedPage }),
		[labels, firstPrintedPage],
	);

	const openDocument = useCallback(async (record: StoredPdf) => {
		setLoading(true);
		setError(null);
		try {
			const pdfjs = await loadPdfJs();
			const loaded = await pdfjs.getDocument({
				data: new Uint8Array(await record.data.arrayBuffer()),
			}).promise;
			const pageLabels = await loaded.getPageLabels().catch(() => null);
			setDoc(loaded);
			// Ignore labels that merely repeat 1, 2, 3 — an offset may be more useful.
			setLabels(
				pageLabels?.some((label, index) => label && label !== String(index + 1))
					? pageLabels
					: null,
			);
			setPageNumber(1);
			setPageTexts(null);
			setChecks({});
		} catch {
			setError("This file could not be opened as a PDF.");
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		let cancelled = false;
		(async () => {
			let record = await loadPdf(paper.id);
			if (cancelled) return;
			if (record) {
				setStored(record);
				void openDocument(record);
			}
			if (!teamId) {
				if (!record) setLoading(false);
				return;
			}
			// With a team linked, fetch a teammate's copy when this browser has
			// none, and offer a newer one when it differs.
			const shared = await pdfApi
				.list(teamId)
				.then((pdfs) => pdfs.find((pdf) => pdf.paperId === paper.id))
				.catch(() => undefined);
			if (cancelled) return;
			if (!record && shared) {
				setTeamStatus(`Getting ${shared.uploadedBy}'s copy from the team…`);
				record = await downloadPdf(teamId, shared);
				if (cancelled) return;
				setStored(record);
				setTeamStatus(`Shared by ${shared.uploadedBy}.`);
				void openDocument(record);
			} else if (!record) setLoading(false);
			else if (
				shared &&
				shared.sha256 !== record.sha256 &&
				Date.parse(shared.savedAt) > Date.parse(record.savedAt)
			)
				setNewerShared(shared);
		})().catch((cause: unknown) => {
			if (cancelled) return;
			setError(
				cause instanceof Error ? cause.message : "Could not read PDF storage.",
			);
			setTeamStatus(null);
			setLoading(false);
		});
		return () => {
			cancelled = true;
		};
	}, [paper.id, teamId, openDocument]);

	async function share(record: StoredPdf) {
		if (!teamId || !team) return;
		if (record.size > MAX_SHARED_PDF_BYTES) {
			setTeamStatus(
				`Kept in this browser only: PDFs over ${MAX_SHARED_PDF_BYTES / 1_000_000} MB are not shared.`,
			);
			return;
		}
		setTeamStatus(`Sharing with ${team.name}…`);
		try {
			await uploadPdf(teamId, record);
			setTeamStatus(`Shared with ${team.name}.`);
		} catch (cause) {
			setTeamStatus(
				`Not shared yet (${cause instanceof Error ? cause.message : "upload failed"}). Sync now in Team will retry.`,
			);
		}
	}

	async function loadNewerShared() {
		if (!teamId || !newerShared) return;
		setTeamStatus(`Getting ${newerShared.uploadedBy}'s copy…`);
		try {
			const record = await downloadPdf(teamId, newerShared);
			setNewerShared(null);
			setStored(record);
			setTeamStatus(`Shared by ${newerShared.uploadedBy}.`);
			await openDocument(record);
		} catch (cause) {
			setTeamStatus(
				cause instanceof Error ? cause.message : "Could not get the team copy.",
			);
		}
	}

	useEffect(() => () => void doc?.destroy(), [doc]);

	// Select whole lines reliably at every zoom (see lib/pdf-text-selection).
	useEffect(() => {
		const layer = textRef.current;
		if (!layer) return;
		const support = enableTextSelection(
			layer,
			layer.closest<HTMLElement>(".pdf-stage"),
		);
		return () => support.destroy();
	}, []);

	// Render the current page: canvas for pixels, text layer for selection.
	useEffect(() => {
		if (!doc) return;
		let cancelled = false;
		(async () => {
			const pdfjs = await loadPdfJs();
			const page = await doc.getPage(pageNumber);
			if (cancelled) return;
			const viewport = page.getViewport({ scale });
			const canvas = canvasRef.current;
			const textLayer = textRef.current;
			const holder = pageRef.current;
			if (!canvas || !textLayer || !holder) return;
			const ratio = window.devicePixelRatio || 1;
			canvas.width = Math.floor(viewport.width * ratio);
			canvas.height = Math.floor(viewport.height * ratio);
			holder.style.width = `${viewport.width}px`;
			holder.style.height = `${viewport.height}px`;
			holder.style.setProperty("--scale-factor", String(viewport.scale));
			holder.style.setProperty("--total-scale-factor", String(viewport.scale));
			renderTask.current?.cancel();
			const task = page.render({
				canvas,
				viewport,
				transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
			});
			renderTask.current = task;
			// Stop the previous page or zoom first: a text layer still streaming
			// would keep adding spans at its old size on top of the new ones.
			textTask.current?.cancel();
			textLayer.replaceChildren();
			const layer = new pdfjs.TextLayer({
				textContentSource: page.streamTextContent(),
				container: textLayer,
				viewport,
			});
			textTask.current = layer;
			await Promise.all([
				task.promise.catch(() => undefined),
				layer.render().catch(() => undefined),
			]);
		})();
		return () => {
			cancelled = true;
		};
	}, [doc, pageNumber, scale]);

	useEffect(
		() => () => {
			textTask.current?.cancel();
			renderTask.current?.cancel();
		},
		[],
	);

	async function extractAllText(): Promise<PageText[]> {
		if (pageTexts) return pageTexts;
		if (!doc) return [];
		const pages: PageText[] = [];
		for (let n = 1; n <= doc.numPages; n += 1) {
			const page = await doc.getPage(n);
			const content = await page.getTextContent();
			const text = content.items
				.map((item) =>
					"str" in item ? `${item.str}${item.hasEOL ? "\n" : ""}` : "",
				)
				.join("");
			pages.push({ page: n, text });
		}
		setPageTexts(pages);
		return pages;
	}

	async function checkAll() {
		const evidence = paper.evidence ?? [];
		setChecks(
			Object.fromEntries(
				evidence.map((item) => [item.id, { status: "pending" }]),
			),
		);
		const pages = await extractAllText();
		const next: Record<string, CheckState> = {};
		for (const item of evidence) {
			const match = findQuote(pages, item.quote);
			next[item.id] = match
				? { status: "found", match, location: locate(match.page) }
				: { status: "missing" };
		}
		setChecks(next);
	}

	async function attach(event: ChangeEvent<HTMLInputElement>) {
		const file = event.target.files?.[0];
		event.target.value = "";
		if (!file) return;
		if (file.type && file.type !== "application/pdf") {
			setError("Choose a PDF file.");
			return;
		}
		if (file.size > MAX_PDF_BYTES) {
			setError("This PDF is larger than 60 MB.");
			return;
		}
		const record: StoredPdf = {
			paperId: paper.id,
			name: file.name,
			size: file.size,
			data: file,
			firstPrintedPage: stored?.firstPrintedPage,
			savedAt: new Date().toISOString(),
		};
		try {
			await savePdf(record);
			setStored(record);
			setNewerShared(null);
			await openDocument(record);
			void share(record);
		} catch (cause) {
			setError(
				cause instanceof Error ? cause.message : "Could not save this PDF.",
			);
		}
	}

	async function remove() {
		if (
			!window.confirm(
				teamId
					? "Remove this PDF from this browser? Your saved passages stay, and the team keeps its copy."
					: "Remove this PDF from this browser? Your saved passages stay.",
			)
		)
			return;
		await deletePdf(paper.id);
		void doc?.destroy();
		setDoc(null);
		setStored(null);
		setPageTexts(null);
		setChecks({});
		setSelection(null);
	}

	async function setFirstPage(value: string) {
		if (!stored) return;
		const number = Number.parseInt(value, 10);
		const record = {
			...stored,
			firstPrintedPage:
				Number.isFinite(number) && number > 0 ? number : undefined,
			// Newer than the team copy, so the next sync shares the numbering.
			savedAt: new Date().toISOString(),
		};
		setStored(record);
		await savePdf(record).catch(() => undefined);
	}

	// Capture a selection made inside the page's text layer (mouse or keyboard).
	useEffect(() => {
		function onSelectionEnd() {
			const current = window.getSelection();
			const layer = textRef.current;
			if (!current || current.isCollapsed || !layer) return;
			if (!layer.contains(current.anchorNode)) return;
			captureRef.current();
		}
		document.addEventListener("mouseup", onSelectionEnd);
		document.addEventListener("keyup", onSelectionEnd);
		return () => {
			document.removeEventListener("mouseup", onSelectionEnd);
			document.removeEventListener("keyup", onSelectionEnd);
		};
	}, []);

	function captureSelection() {
		const text = window.getSelection()?.toString() ?? "";
		const quote = dehyphenate(text);
		if (quote.length < 3) return;
		setSelection({ quote, page: pageNumber });
		setLocation(locate(pageNumber));
		setSavedMessage(null);
	}

	function saveSelection(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!selection || !location.trim()) return;
		onAddEvidence({
			id: `evidence-${crypto.randomUUID()}`,
			kind,
			quote: selection.quote.slice(0, 5000),
			location: location.trim().slice(0, 200),
			note: note.trim(),
			// Captured from the PDF's own text, so it matches the source by construction.
			verified: true,
			createdAt: new Date().toISOString(),
		});
		setSavedMessage(`Saved as ${kind} evidence at ${location.trim()}.`);
		setSelection(null);
		setNote("");
		window.getSelection()?.removeAllRanges();
	}

	const captureRef = useRef(captureSelection);
	captureRef.current = captureSelection;

	const numPages = doc?.numPages ?? 0;
	const evidence = paper.evidence ?? [];

	return (
		<div className="modal-backdrop pdf-backdrop">
			<div
				ref={dialogRef}
				className="workspace-modal pdf-reader"
				role="dialog"
				aria-modal="true"
				aria-labelledby="pdf-reader-title"
			>
				<header className="pdf-reader-head">
					<div className="pdf-reader-title">
						<span className="eyebrow">PDF READER</span>
						<h2 id="pdf-reader-title">{paper.title}</h2>
					</div>
					{doc && (
						<div className="pdf-reader-controls">
							<button
								type="button"
								className="icon-button"
								aria-label="Previous page"
								disabled={pageNumber <= 1}
								onClick={() => setPageNumber((n) => Math.max(1, n - 1))}
							>
								<ChevronLeft size={17} />
							</button>
							<label className="pdf-page-input">
								<span className="sr-only">Page</span>
								<input
									type="number"
									min={1}
									max={numPages}
									value={pageNumber}
									onChange={(event) => {
										const n = Number(event.target.value);
										if (n >= 1 && n <= numPages) setPageNumber(n);
									}}
								/>
								<span>/ {numPages}</span>
							</label>
							<button
								type="button"
								className="icon-button"
								aria-label="Next page"
								disabled={pageNumber >= numPages}
								onClick={() => setPageNumber((n) => Math.min(numPages, n + 1))}
							>
								<ChevronRight size={17} />
							</button>
							<span className="pdf-reader-sep" aria-hidden="true" />
							<button
								type="button"
								className="icon-button"
								aria-label="Zoom out"
								onClick={() => setScale((s) => Math.max(0.6, s - 0.15))}
							>
								<ZoomOut size={17} />
							</button>
							<span className="pdf-zoom">{Math.round(scale * 100)}%</span>
							<button
								type="button"
								className="icon-button"
								aria-label="Zoom in"
								onClick={() => setScale((s) => Math.min(2.5, s + 0.15))}
							>
								<ZoomIn size={17} />
							</button>
						</div>
					)}
					<button
						type="button"
						className="icon-button"
						aria-label="Close PDF reader"
						onClick={onClose}
					>
						<X size={20} />
					</button>
				</header>

				<div className="pdf-reader-body">
					<section className="pdf-stage" aria-label="PDF page">
						{loading && (
							<p className="pdf-status">
								<Loader2 size={18} className="spin" /> Opening PDF…
							</p>
						)}
						{!loading && !doc && (
							<div className="pdf-empty">
								<FileUp size={34} />
								<h3>Attach the paper's PDF</h3>
								<p>
									Read it here, select a passage to save it as evidence with its
									page number, and check your saved quotes against the PDF text.
									{team
										? ` The file is shared with ${team.name}.`
										: " The file stays in this browser."}
								</p>
								<button
									type="button"
									className="primary-button"
									onClick={() => fileRef.current?.click()}
								>
									<FileUp size={16} /> Choose PDF
								</button>
							</div>
						)}
						{error && (
							<p className="research-error" role="alert">
								{error}
							</p>
						)}
						<div className="pdf-page" ref={pageRef} hidden={!doc}>
							<canvas ref={canvasRef} />
							<div ref={textRef} className="textLayer" />
						</div>
						<input
							ref={fileRef}
							type="file"
							accept="application/pdf,.pdf"
							className="sr-only"
							tabIndex={-1}
							aria-label="PDF file for this paper"
							onChange={attach}
						/>
					</section>

					<aside className="pdf-side" aria-label="Evidence from this PDF">
						<section className="pdf-side-block">
							<h3>
								<Quote size={15} /> Save a passage
							</h3>
							{!selection ? (
								<p className="pdf-hint">
									{doc
										? "Select text on the page to capture it with its page number."
										: "Attach the PDF first."}
								</p>
							) : (
								<form
									className="workspace-form pdf-capture"
									onSubmit={saveSelection}
								>
									<blockquote>“{selection.quote}”</blockquote>
									<label>
										Location
										<input
											required
											maxLength={200}
											value={location}
											onChange={(event) => setLocation(event.target.value)}
										/>
									</label>
									<label>
										Evidence type
										<select
											value={kind}
											onChange={(event) =>
												setKind(event.target.value as Evidence["kind"])
											}
										>
											<option value="claim">Claim</option>
											<option value="method">Method</option>
											<option value="result">Result</option>
											<option value="limitation">Limitation</option>
										</select>
									</label>
									<label>
										Your interpretation (optional)
										<textarea
											rows={3}
											maxLength={2000}
											value={note}
											onChange={(event) => setNote(event.target.value)}
										/>
									</label>
									<div className="pdf-capture-actions">
										<button
											type="button"
											className="ghost-button"
											onClick={() => setSelection(null)}
										>
											Discard
										</button>
										<button type="submit" className="primary-button">
											<CheckCircle2 size={16} /> Save evidence
										</button>
									</div>
								</form>
							)}
							{savedMessage && (
								<p className="pdf-saved" role="status">
									{savedMessage}
								</p>
							)}
						</section>

						<section className="pdf-side-block">
							<h3>
								<SearchCheck size={15} /> Check saved quotes
							</h3>
							{evidence.length === 0 ? (
								<p className="pdf-hint">
									No passages saved for this paper yet.
								</p>
							) : (
								<>
									<button
										type="button"
										className="ghost-button"
										disabled={!doc}
										onClick={checkAll}
									>
										Check {evidence.length}{" "}
										{evidence.length === 1 ? "quote" : "quotes"} against the PDF
									</button>
									<ul className="pdf-checks">
										{evidence.map((item) => {
											const check = checks[item.id];
											return (
												<li key={item.id}>
													<p className="pdf-check-quote">“{item.quote}”</p>
													<p className="pdf-check-meta">
														Saved at {item.location}
														{item.verified ? " · source-checked" : ""}
													</p>
													{check?.status === "pending" && (
														<p className="pdf-check pdf-check--pending">
															<Loader2 size={13} className="spin" /> Checking…
														</p>
													)}
													{check?.status === "found" && (
														<p className="pdf-check pdf-check--found">
															<CheckCircle2 size={13} />
															{check.match.kind === "exact"
																? "Found word for word"
																: "Found (punctuation differs)"}{" "}
															on {check.location}
															<button
																type="button"
																className="text-action"
																onClick={() => setPageNumber(check.match.page)}
															>
																Show page
															</button>
															{!item.verified && (
																<button
																	type="button"
																	className="text-action"
																	onClick={() => onVerifyEvidence(item.id)}
																>
																	Mark source-checked
																</button>
															)}
														</p>
													)}
													{check?.status === "missing" && (
														<p className="pdf-check pdf-check--missing">
															<TriangleAlert size={13} /> Not found in this PDF.
															Check the wording.
														</p>
													)}
												</li>
											);
										})}
									</ul>
								</>
							)}
						</section>

						{(stored || teamStatus) && (
							<section className="pdf-side-block pdf-file">
								<h3>File</h3>
								{stored && (
									<p className="pdf-hint">
										{stored.name} · {(stored.size / 1_000_000).toFixed(1)} MB
									</p>
								)}
								{teamStatus && (
									<p className="pdf-hint" role="status">
										{teamStatus}
									</p>
								)}
								{newerShared && (
									<p className="pdf-saved">
										{newerShared.uploadedBy} attached a newer copy (
										{newerShared.name}).{" "}
										<button
											type="button"
											className="text-action"
											onClick={loadNewerShared}
										>
											Use team copy
										</button>
									</p>
								)}
								{stored && !labels && (
									<label className="pdf-first-page">
										Printed number of PDF page 1
										<input
											type="number"
											min={1}
											placeholder="1"
											value={stored.firstPrintedPage ?? ""}
											onChange={(event) => setFirstPage(event.target.value)}
										/>
									</label>
								)}
								{stored && (
									<div className="pdf-capture-actions">
										<button
											type="button"
											className="ghost-button"
											onClick={() => fileRef.current?.click()}
										>
											<FileUp size={15} /> Replace
										</button>
										<button
											type="button"
											className="ghost-button"
											onClick={remove}
										>
											<Trash2 size={15} /> Remove
										</button>
									</div>
								)}
							</section>
						)}
					</aside>
				</div>
			</div>
		</div>
	);
}
