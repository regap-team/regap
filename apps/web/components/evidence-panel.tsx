"use client";

import { type FormEvent, useState } from "react";
import type { Evidence, Paper } from "@/lib/research-models";

export function EvidencePanel({
	paper,
	onAdd,
	onRemove,
}: {
	paper: Paper;
	onAdd: (evidence: Evidence) => void;
	onRemove: (id: string) => void;
}) {
	const [open, setOpen] = useState(false);
	const [kind, setKind] = useState<Evidence["kind"]>("limitation");
	const [quote, setQuote] = useState("");
	const [location, setLocation] = useState("");
	const [note, setNote] = useState("");
	const [verified, setVerified] = useState(false);
	function save(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!quote.trim() || !location.trim()) return;
		onAdd({
			id: `evidence-${crypto.randomUUID()}`,
			kind,
			quote: quote.trim(),
			location: location.trim(),
			note: note.trim(),
			verified,
			createdAt: new Date().toISOString(),
		});
		setQuote("");
		setLocation("");
		setNote("");
		setVerified(false);
		setOpen(false);
	}
	return (
		<section className="research-panel" aria-label="Paper evidence">
			<h4>Evidence and source passages</h4>
			<p className="research-help">
				Save exact passages from the original paper. Verification is your
				assessment, not an automatic fact check.
			</p>
			{(paper.evidence ?? []).map((item) => (
				<article className="evidence-record" key={item.id}>
					<strong>
						{item.kind} ·{" "}
						{item.verified ? "Checked against source" : "Awaiting source check"}
					</strong>
					<blockquote>{item.quote}</blockquote>
					<p className="evidence-location">{item.location}</p>
					{item.note && <p>{item.note}</p>}
					<button
						type="button"
						className="text-action"
						onClick={() => onRemove(item.id)}
					>
						Remove evidence
					</button>
				</article>
			))}
			{!paper.evidence?.length && <p>No source passages recorded yet.</p>}
			{(paper.evidence?.length ?? 0) < 100 && (
				<button
					type="button"
					className="ghost-button"
					aria-expanded={open}
					onClick={() => setOpen(!open)}
				>
					{open ? "Cancel evidence entry" : "Add source evidence"}
				</button>
			)}
			{open && (
				<form className="workspace-form research-form" onSubmit={save}>
					<label>
						Evidence type
						<select
							value={kind}
							onChange={(event) =>
								setKind(event.target.value as Evidence["kind"])
							}
						>
							<option value="limitation">Limitation</option>
							<option value="claim">Claim</option>
							<option value="method">Method</option>
							<option value="result">Result</option>
						</select>
					</label>
					<label>
						Exact source quote
						<textarea
							required
							maxLength={5000}
							rows={4}
							value={quote}
							onChange={(event) => setQuote(event.target.value)}
							placeholder="Paste the exact passage from the paper"
						/>
					</label>
					<label>
						Page or section location
						<input
							required
							maxLength={200}
							value={location}
							onChange={(event) => setLocation(event.target.value)}
							placeholder="e.g. PDF page 7, Section 5.2"
						/>
					</label>
					<label>
						Your interpretation
						<textarea
							maxLength={2000}
							rows={3}
							value={note}
							onChange={(event) => setNote(event.target.value)}
							placeholder="Explain what this passage supports and its boundaries"
						/>
					</label>
					<label className="research-check">
						<input
							type="checkbox"
							checked={verified}
							onChange={(event) => setVerified(event.target.checked)}
						/>
						I checked this quote and location against the original source
					</label>
					<button className="primary-button" type="submit">
						Save evidence
					</button>
				</form>
			)}
		</section>
	);
}
