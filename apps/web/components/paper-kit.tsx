"use client";

import { Download, ExternalLink, FileCode2 } from "lucide-react";
import { useId, useMemo, useState } from "react";
import {
	CUSTOM_TERMS_STORAGE_KEY,
	type CustomTerm,
	isCustomTermList,
} from "@/lib/coverage";
import { buildPaperKit } from "@/lib/paper-kit";
import type { Paper } from "@/lib/research-models";
import type { TraceChain } from "@/lib/traceability";
import { bytesToBase64, createZip } from "@/lib/zip";

/** Overleaf's "Open in Overleaf" endpoint (https://www.overleaf.com/devs). */
const OVERLEAF_DOCS = "https://www.overleaf.com/docs";

function savedCustomTerms(): CustomTerm[] {
	try {
		const parsed: unknown = JSON.parse(
			window.localStorage.getItem(CUSTOM_TERMS_STORAGE_KEY) ?? "[]",
		);
		return isCustomTermList(parsed) ? parsed : [];
	} catch {
		return [];
	}
}

function plural(count: number, word: string) {
	return `${count} ${word}${count === 1 ? "" : "s"}`;
}

export function PaperKitPanel({
	chain,
	libraryPapers,
}: {
	chain: TraceChain;
	libraryPapers: Paper[];
}) {
	const headingId = useId();
	const [status, setStatus] = useState<string | null>(null);
	const preview = useMemo(
		() => buildPaperKit(chain, { libraryPapers }),
		[chain, libraryPapers],
	);

	function build() {
		return buildPaperKit(chain, {
			libraryPapers,
			customTerms: savedCustomTerms(),
			generatedAt: new Date(),
		});
	}

	function openInOverleaf() {
		const kit = build();
		const form = document.createElement("form");
		form.method = "post";
		form.action = OVERLEAF_DOCS;
		form.target = "_blank";
		form.rel = "noopener";
		form.hidden = true;
		for (const [name, value] of [
			[
				"snip_uri",
				`data:application/zip;base64,${bytesToBase64(createZip(kit.files))}`,
			],
			["engine", "pdflatex"],
			["main_document", "main.tex"],
		]) {
			const input = document.createElement("input");
			input.type = "hidden";
			input.name = name as string;
			input.value = value as string;
			form.append(input);
		}
		document.body.append(form);
		form.submit();
		form.remove();
		setStatus(
			"Opened Overleaf in a new tab. Sign in there if it asks, and the project opens with main.tex.",
		);
	}

	function download() {
		const kit = build();
		const url = URL.createObjectURL(
			new Blob([createZip(kit.files)], { type: "application/zip" }),
		);
		const link = document.createElement("a");
		link.href = url;
		link.download = kit.fileName;
		link.click();
		window.setTimeout(() => URL.revokeObjectURL(url), 0);
		setStatus(
			`Downloaded ${kit.fileName}. In Overleaf, choose New project, then Upload project.`,
		);
	}

	return (
		<section className="paper-kit" aria-labelledby={headingId}>
			<h4 id={headingId}>
				<FileCode2 size={15} aria-hidden="true" /> Paper kit (LaTeX)
			</h4>
			<p className="paper-kit-text">
				A LaTeX project to write this gap up: related work with page-cited
				quotes, a comparison table, the results and a reproducibility appendix.
			</p>
			<p className="paper-kit-counts">
				{plural(preview.papers, "paper")} · {plural(preview.quotes, "quote")} ·{" "}
				{plural(preview.experiments, "experiment")}
			</p>
			<div className="paper-kit-actions">
				<button
					type="button"
					className="ghost-button"
					onClick={openInOverleaf}
					title="Sends these files to overleaf.com and opens them as a new project in your Overleaf account"
				>
					<ExternalLink size={14} aria-hidden="true" /> Open in Overleaf
				</button>
				<button type="button" className="ghost-button" onClick={download}>
					<Download size={14} aria-hidden="true" /> Download .zip
				</button>
			</div>
			{status && (
				<p className="paper-kit-status" role="status">
					{status}
				</p>
			)}
		</section>
	);
}
