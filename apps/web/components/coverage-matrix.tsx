"use client";

import {
	ArrowLeftRight,
	ArrowUpRight,
	CircleHelp,
	Download,
	FlaskConical,
	Grid3x3,
	Plus,
	Sparkles,
	Star,
	X,
} from "lucide-react";
import {
	type FormEvent,
	type KeyboardEvent,
	type ReactNode,
	useId,
	useMemo,
	useState,
} from "react";
import { CitationBadges } from "@/components/citation-badge";
import { usePersistentState } from "@/hooks/use-persistent-state";
import {
	buildCoverageMatrix,
	type CellState,
	type CoverageCell,
	type CoverageFilter,
	CUSTOM_TERMS_STORAGE_KEY,
	type CustomTerm,
	cleanTermLabel,
	draftGapFromCell,
	experimentCoverage,
	FACET_IDS,
	FACETS,
	type FacetId,
	facetValues,
	findTermSpans,
	type GapDraft,
	isCustomTermList,
	MAX_CUSTOM_TERMS,
	paperCoverage,
	type TermSpan,
} from "@/lib/coverage";
import {
	bibtexKeys,
	comparisonRows,
	comparisonTableLatex,
	matrixCsv,
	matrixLatex,
} from "@/lib/coverage-export";
import type { Experiment } from "@/lib/research-data";
import type { Evidence, Gap, Paper } from "@/lib/research-models";
import { citationAuthor } from "@/lib/traceability";

type Axes = { row: FacetId; column: FacetId };

/** Pairs a lab is most likely to compare, best first. */
const PREFERRED_AXES: Array<[FacetId, FacetId]> = [
	["attack", "explainer"],
	["attack", "model"],
	["explainer", "model"],
	["model", "dataset"],
	["attack", "dataset"],
	["explainer", "modality"],
	["model", "modality"],
	["dataset", "metric"],
];

function defaultAxes(counts: Record<FacetId, number>): Axes {
	const pair = PREFERRED_AXES.find(
		([row, column]) => counts[row] > 0 && counts[column] > 0,
	);
	if (pair) return { row: pair[0], column: pair[1] };
	const ranked = [...FACET_IDS].sort((a, b) => counts[b] - counts[a]);
	return { row: ranked[0] ?? "attack", column: ranked[1] ?? "explainer" };
}

const stateLabels: Record<CellState, string> = {
	papers: "Tested in your papers",
	ours: "Only your experiments",
	both: "Papers and your experiments",
	empty: "Open: no passage covers it",
};

const statusLabels: Record<Experiment["status"], string> = {
	planned: "Planned",
	"in-progress": "In progress",
	complete: "Complete",
};

function plural(count: number, one: string, many = `${one}s`) {
	return `${count} ${count === 1 ? one : many}`;
}

/** "Abdukhamidov ’24" */
function shortCite(paper: Paper) {
	const author = citationAuthor(paper.authors).split(/\s+/)[0] ?? "";
	return `${author} ’${String(paper.year).slice(-2)}`;
}

function cellDescription(
	cell: CoverageCell,
	rowFacet: FacetId,
	columnFacet: FacetId,
) {
	const pair = `${FACETS[rowFacet].label} ${cell.row} with ${FACETS[columnFacet].label.toLowerCase()} ${cell.column}`;
	const papers = cell.papers
		.map(({ paper }) => `${citationAuthor(paper.authors)} ${paper.year}`)
		.join("; ");
	switch (cell.state) {
		case "papers":
			return `${pair}: tested in ${plural(cell.papers.length, "paper")} (${papers}).`;
		case "ours":
			return `${pair}: no paper covers it, but ${plural(cell.experiments.length, "experiment")} of yours ${cell.experiments.length === 1 ? "does" : "do"}.`;
		case "both":
			return `${pair}: tested in ${plural(cell.papers.length, "paper")} (${papers}) and ${plural(cell.experiments.length, "experiment")} of yours.`;
		default:
			return `${pair}: open. No saved passage covers it.`;
	}
}

function Highlighted({ text, spans }: { text: string; spans: TermSpan[] }) {
	const parts: ReactNode[] = [];
	let cursor = 0;
	for (const span of spans) {
		if (span.start < cursor) continue;
		if (span.start > cursor) parts.push(text.slice(cursor, span.start));
		parts.push(
			<mark key={span.start} className="coverage-mark">
				{text.slice(span.start, span.end)}
			</mark>,
		);
		cursor = span.end;
	}
	if (cursor < text.length) parts.push(text.slice(cursor));
	return <>{parts}</>;
}

function CellContent({ cell }: { cell: CoverageCell }) {
	const first = cell.papers[0]?.paper;
	const more = cell.papers.length - 1;
	return (
		<>
			{first && (
				<span className="coverage-cell-cite">
					{shortCite(first)}
					{more > 0 && <small>+{more}</small>}
				</span>
			)}
			{cell.experiments.length > 0 && (
				<span className="coverage-cell-ours">
					<Star size={11} aria-hidden="true" />
					{first ? "Ours" : "This work"}
				</span>
			)}
			{cell.state === "empty" && (
				<span className="coverage-cell-open">
					<Plus size={12} aria-hidden="true" />
					Open
				</span>
			)}
		</>
	);
}

type CoverageMatrixViewProps = {
	/** Visible papers: yours plus any samples on screen. */
	papers: Paper[];
	experiments: Experiment[];
	gaps: Gap[];
	dataReady: boolean;
	onSelectPaper: (id: string) => void;
	onSelectGap: (id: string) => void;
	onSelectExperiment: (id: string) => void;
	onDraftGap: (draft: GapDraft) => void;
	onOpenLibrary: () => void;
	onDownload: (
		text: string,
		type: string,
		filename: string,
		notice: string,
	) => void;
};

export function CoverageMatrixView({
	papers,
	experiments,
	gaps,
	dataReady,
	onSelectPaper,
	onSelectGap,
	onSelectExperiment,
	onDraftGap,
	onOpenLibrary,
	onDownload,
}: CoverageMatrixViewProps) {
	const baseId = useId();
	const [customTerms, setCustomTerms] = usePersistentState<CustomTerm[]>(
		CUSTOM_TERMS_STORAGE_KEY,
		[],
		isCustomTermList,
	);
	const [chosenAxes, setChosenAxes] = useState<Axes | null>(null);
	const [filter, setFilter] = useState<CoverageFilter>(null);
	const [selected, setSelected] = useState<{
		row: string;
		column: string;
	} | null>(null);
	const [focusIndex, setFocusIndex] = useState<[number, number]>([0, 0]);
	const [chosenTableFacets, setChosenTableFacets] = useState<FacetId[] | null>(
		null,
	);
	const [termFacet, setTermFacet] = useState<FacetId>("attack");
	const [termLabel, setTermLabel] = useState("");
	const [termError, setTermError] = useState<string | null>(null);

	const paperSources = useMemo(
		() => papers.map((paper) => paperCoverage(paper, customTerms)),
		[papers, customTerms],
	);
	const experimentSources = useMemo(
		() =>
			experiments.map((experiment) =>
				experimentCoverage(experiment, customTerms),
			),
		[experiments, customTerms],
	);
	const valuesByFacet = useMemo(
		() =>
			Object.fromEntries(
				FACET_IDS.map((facet) => [
					facet,
					facetValues(facet, paperSources, experimentSources, customTerms),
				]),
			) as Record<FacetId, string[]>,
		[paperSources, experimentSources, customTerms],
	);
	const counts = useMemo(
		() =>
			Object.fromEntries(
				FACET_IDS.map((facet) => [facet, valuesByFacet[facet].length]),
			) as Record<FacetId, number>,
		[valuesByFacet],
	);
	const axes = chosenAxes ?? defaultAxes(counts);
	const activeFilter =
		filter &&
		filter.facet !== axes.row &&
		filter.facet !== axes.column &&
		valuesByFacet[filter.facet].includes(filter.value)
			? filter
			: null;

	const matrix = useMemo(
		() =>
			buildCoverageMatrix({
				papers: paperSources,
				experiments: experimentSources,
				rowFacet: axes.row,
				columnFacet: axes.column,
				filter: activeFilter,
				custom: customTerms,
			}),
		[
			paperSources,
			experimentSources,
			axes.row,
			axes.column,
			activeFilter,
			customTerms,
		],
	);
	const keys = useMemo(() => bibtexKeys(papers), [papers]);
	const hasAnyTag = FACET_IDS.some((facet) => counts[facet] > 0);

	const selectedCell = selected
		? matrix.cells
				.flat()
				.find(
					(cell) =>
						cell.row === selected.row && cell.column === selected.column,
				)
		: undefined;
	const openCells = matrix.cells
		.flat()
		.filter((cell) => cell.state === "empty");

	const tableFacets = useMemo(
		() =>
			(
				chosenTableFacets ??
				FACET_IDS.filter((facet) => counts[facet] > 0).slice(0, 5)
			).filter((facet) => counts[facet] > 0),
		[chosenTableFacets, counts],
	);
	const tableRows = useMemo(
		() =>
			comparisonRows(
				paperSources.filter(
					(source) =>
						!activeFilter ||
						Object.hasOwn(
							source.mentions[activeFilter.facet],
							activeFilter.value,
						),
				),
				experimentSources.filter(
					(source) =>
						!activeFilter ||
						source.values[activeFilter.facet].includes(activeFilter.value),
				),
				tableFacets,
				customTerms,
			),
		[paperSources, experimentSources, tableFacets, customTerms, activeFilter],
	);

	function changeAxes(next: Axes) {
		setChosenAxes(next);
		setSelected(null);
		setFocusIndex([0, 0]);
		if (filter && (filter.facet === next.row || filter.facet === next.column))
			setFilter(null);
	}

	function setAxis(which: "row" | "column", facet: FacetId) {
		const other = which === "row" ? axes.column : axes.row;
		// Picking the facet already on the other axis swaps the two.
		const next =
			facet === other
				? { row: axes.column, column: axes.row }
				: { ...axes, [which]: facet };
		changeAxes(next);
	}

	function selectCell(rowIndex: number, columnIndex: number) {
		const cell = matrix.cells[rowIndex]?.[columnIndex];
		if (!cell) return;
		setFocusIndex([rowIndex, columnIndex]);
		setSelected((current) =>
			current?.row === cell.row && current.column === cell.column
				? null
				: { row: cell.row, column: cell.column },
		);
	}

	function cellId(rowIndex: number, columnIndex: number) {
		return `${baseId}-cell-${rowIndex}-${columnIndex}`;
	}

	function moveFocus(event: KeyboardEvent<HTMLTableElement>) {
		const lastRow = matrix.rows.length - 1;
		const lastColumn = matrix.columns.length - 1;
		const row = Math.min(focusIndex[0], lastRow);
		const column = Math.min(focusIndex[1], lastColumn);
		const moves: Record<string, [number, number]> = {
			ArrowUp: [Math.max(0, row - 1), column],
			ArrowDown: [Math.min(lastRow, row + 1), column],
			ArrowLeft: [row, Math.max(0, column - 1)],
			ArrowRight: [row, Math.min(lastColumn, column + 1)],
			Home: [row, 0],
			End: [row, lastColumn],
		};
		const next = moves[event.key];
		if (!next) return;
		event.preventDefault();
		setFocusIndex(next);
		document.getElementById(cellId(next[0], next[1]))?.focus();
	}

	function addTerm(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const label = cleanTermLabel(termLabel);
		if (!label) {
			setTermError("Use 2 to 40 characters.");
			return;
		}
		if (
			customTerms.some(
				(item) =>
					item.facet === termFacet &&
					item.label.toLowerCase() === label.toLowerCase(),
			)
		) {
			setTermError(
				`${label} is already in your ${FACETS[termFacet].plural.toLowerCase()}.`,
			);
			return;
		}
		if (customTerms.length >= MAX_CUSTOM_TERMS) {
			setTermError(`You can keep up to ${MAX_CUSTOM_TERMS} terms.`);
			return;
		}
		setCustomTerms((previous) => [...previous, { facet: termFacet, label }]);
		setTermLabel("");
		setTermError(null);
	}

	function draft(cell: CoverageCell) {
		onDraftGap(
			draftGapFromCell(matrix, cell, paperSources, { filter: activeFilter }),
		);
	}

	const axisSlug = `${axes.row}-${axes.column}`;

	if (!hasAnyTag)
		return (
			<div className="coverage-view">
				<div className="empty-state coverage-empty">
					<Grid3x3 size={27} />
					<h3>No coverage to map yet</h3>
					<p>
						The matrix is built from the Method and Result passages you save on
						papers, and from your experiments. Save a passage that names an
						attack, explainer, model or dataset, for example “We evaluate
						attacks against various DNNs and interpreters (e.g., Grad, CAM, RTS,
						and MASK).”, and it appears here.
					</p>
					<button
						type="button"
						className="ghost-button"
						onClick={onOpenLibrary}
						disabled={!dataReady}
					>
						Open the paper library <ArrowUpRight size={15} />
					</button>
				</div>
				<TermsPanel
					customTerms={customTerms}
					termFacet={termFacet}
					termLabel={termLabel}
					termError={termError}
					onFacet={setTermFacet}
					onLabel={(value) => {
						setTermLabel(value);
						setTermError(null);
					}}
					onSubmit={addTerm}
					onRemove={(term) =>
						setCustomTerms((previous) =>
							previous.filter((item) => item !== term),
						)
					}
				/>
			</div>
		);

	const covered = matrix.summary.papers + matrix.summary.both;
	const [focusRow, focusColumn] = focusIndex;
	const filterValue = activeFilter
		? `${activeFilter.facet}\u0000${activeFilter.value}`
		: "";

	return (
		<div className="coverage-view">
			<div className="collection-toolbar coverage-toolbar">
				<div>
					<span className="collection-count">
						{matrix.summary.total > 0
							? `${covered} of ${plural(matrix.summary.total, "combination")} tested in your papers`
							: "No combinations to compare yet"}
					</span>
					<span className="collection-subtitle">
						· {plural(matrix.paperCount, "paper")},{" "}
						{plural(matrix.experimentCount, "experiment")}
					</span>
				</div>
				<div className="coverage-axes">
					<label className="sort-field">
						Rows
						<select
							aria-label="Rows"
							value={axes.row}
							onChange={(event) =>
								setAxis("row", event.target.value as FacetId)
							}
						>
							{FACET_IDS.map((facet) => (
								<option key={facet} value={facet}>
									{FACETS[facet].plural} ({counts[facet]})
								</option>
							))}
						</select>
					</label>
					<button
						type="button"
						className="icon-button coverage-swap"
						aria-label="Swap rows and columns"
						title="Swap rows and columns"
						onClick={() => changeAxes({ row: axes.column, column: axes.row })}
					>
						<ArrowLeftRight size={16} />
					</button>
					<label className="sort-field">
						Columns
						<select
							aria-label="Columns"
							value={axes.column}
							onChange={(event) =>
								setAxis("column", event.target.value as FacetId)
							}
						>
							{FACET_IDS.map((facet) => (
								<option key={facet} value={facet}>
									{FACETS[facet].plural} ({counts[facet]})
								</option>
							))}
						</select>
					</label>
					<label className="sort-field">
						Only
						<select
							aria-label="Only sources that name"
							value={filterValue}
							onChange={(event) => {
								const [facet, value] = event.target.value.split("\u0000");
								setFilter(
									facet && value ? { facet: facet as FacetId, value } : null,
								);
								setSelected(null);
							}}
						>
							<option value="">All sources</option>
							{FACET_IDS.filter(
								(facet) =>
									facet !== axes.row &&
									facet !== axes.column &&
									counts[facet] > 0,
							).map((facet) => (
								<optgroup key={facet} label={FACETS[facet].plural}>
									{valuesByFacet[facet].map((value) => (
										<option key={value} value={`${facet}\u0000${value}`}>
											{value}
										</option>
									))}
								</optgroup>
							))}
						</select>
					</label>
				</div>
			</div>

			<div className="coverage-legend-row">
				<ul className="coverage-legend" aria-label="Legend">
					{(["papers", "ours", "both", "empty"] as const).map((state) => (
						<li key={state}>
							<span
								className={`coverage-swatch coverage-swatch--${state}`}
								aria-hidden="true"
							/>
							{stateLabels[state]}
							<strong>{matrix.summary[state]}</strong>
						</li>
					))}
				</ul>
				<div className="coverage-exports">
					<button
						type="button"
						className="ghost-button toolbar-action"
						disabled={matrix.summary.total === 0}
						title="Download this matrix as a LaTeX table with \cite keys from your BibTeX export"
						onClick={() =>
							onDownload(
								matrixLatex(matrix, keys),
								"application/x-tex;charset=utf-8",
								`regap-coverage-${axisSlug}.tex`,
								`Downloaded the matrix as LaTeX (regap-coverage-${axisSlug}.tex). Its \\cite keys match Paper library → BibTeX.`,
							)
						}
					>
						<Download size={15} /> LaTeX
					</button>
					<button
						type="button"
						className="ghost-button toolbar-action"
						disabled={matrix.summary.total === 0}
						title="Download this matrix as CSV for a spreadsheet"
						onClick={() =>
							onDownload(
								matrixCsv(matrix),
								"text/csv;charset=utf-8",
								`regap-coverage-${axisSlug}.csv`,
								`Downloaded the matrix as CSV (regap-coverage-${axisSlug}.csv).`,
							)
						}
					>
						<Download size={15} /> CSV
					</button>
				</div>
			</div>

			<div className="coverage-layout">
				<div className="coverage-matrix-column">
					{matrix.rows.length === 0 || matrix.columns.length === 0 ? (
						<div className="coverage-missing">
							<Grid3x3 size={22} aria-hidden="true" />
							<p>
								{matrix.rows.length === 0 && matrix.columns.length === 0
									? `None of your passages name ${FACETS[axes.row].plural.toLowerCase()} or ${FACETS[axes.column].plural.toLowerCase()} yet.`
									: `None of your passages name ${FACETS[matrix.rows.length === 0 ? axes.row : axes.column].plural.toLowerCase()} yet${activeFilter ? ` among sources with ${activeFilter.value}` : ""}.`}{" "}
								Pick other rows or columns, or save a passage that names one.
							</p>
						</div>
					) : (
						<section
							className="coverage-table-wrap"
							aria-label={`${FACETS[axes.row].plural} by ${FACETS[axes.column].plural.toLowerCase()}`}
						>
							<table className="coverage-table" onKeyDown={moveFocus}>
								<caption className="sr-only">
									{FACETS[axes.row].plural} (rows) by{" "}
									{FACETS[axes.column].plural.toLowerCase()} (columns). Use the
									arrow keys to move between cells and Enter to open one.
								</caption>
								<thead>
									<tr>
										<th scope="col" className="coverage-corner">
											<span>{FACETS[axes.row].label}</span>
											<span aria-hidden="true">╲</span>
											<span>{FACETS[axes.column].label}</span>
										</th>
										{matrix.columns.map((column) => (
											<th key={column} scope="col">
												{column}
											</th>
										))}
									</tr>
								</thead>
								<tbody>
									{matrix.rows.map((row, rowIndex) => (
										<tr key={row}>
											<th scope="row">{row}</th>
											{(matrix.cells[rowIndex] ?? []).map(
												(cell, columnIndex) => {
													const isSelected =
														selected?.row === cell.row &&
														selected.column === cell.column;
													const focusable =
														rowIndex ===
															Math.min(focusRow, matrix.rows.length - 1) &&
														columnIndex ===
															Math.min(focusColumn, matrix.columns.length - 1);
													return (
														<td key={cell.column}>
															<button
																id={cellId(rowIndex, columnIndex)}
																type="button"
																className={`coverage-cell coverage-cell--${cell.state}`}
																aria-pressed={isSelected}
																aria-label={cellDescription(
																	cell,
																	axes.row,
																	axes.column,
																)}
																tabIndex={focusable ? 0 : -1}
																onClick={() =>
																	selectCell(rowIndex, columnIndex)
																}
															>
																<CellContent cell={cell} />
															</button>
														</td>
													);
												},
											)}
										</tr>
									))}
								</tbody>
							</table>
						</section>
					)}
				</div>

				<aside
					className={`coverage-detail ${selectedCell ? `coverage-detail--${selectedCell.state}` : ""}`}
					aria-label="Cell details"
					aria-live="polite"
				>
					{selectedCell ? (
						<CellDetail
							cell={selectedCell}
							rowFacet={axes.row}
							columnFacet={axes.column}
							gaps={gaps}
							filter={activeFilter}
							customTerms={customTerms}
							dataReady={dataReady}
							onClose={() => setSelected(null)}
							onSelectPaper={onSelectPaper}
							onSelectGap={onSelectGap}
							onSelectExperiment={onSelectExperiment}
							onDraft={() => draft(selectedCell)}
						/>
					) : (
						<div className="coverage-detail-hint">
							<span className="coverage-detail-kicker">
								<Sparkles size={13} aria-hidden="true" /> How to read it
							</span>
							<p>
								A filled cell names the papers whose saved method or result
								passages cover both values.{" "}
								<Star
									size={11}
									className="coverage-hint-star"
									aria-hidden="true"
								/>{" "}
								marks your own experiments. Select a cell to see the quotes
								behind it.
							</p>
							{openCells.length > 0 ? (
								<>
									<p>
										<strong>
											{plural(openCells.length, "combination")} no passage
											covers.
										</strong>{" "}
										Each is a candidate gap until a wider search finds prior
										work.
									</p>
									<ul className="coverage-open-list">
										{openCells.slice(0, 4).map((cell) => (
											<li key={`${cell.row}-${cell.column}`}>
												<button
													type="button"
													onClick={() =>
														selectCell(
															matrix.rows.indexOf(cell.row),
															matrix.columns.indexOf(cell.column),
														)
													}
												>
													{cell.row} × {cell.column}
													<ArrowUpRight size={13} aria-hidden="true" />
												</button>
											</li>
										))}
									</ul>
								</>
							) : (
								matrix.summary.total > 0 && (
									<p>Every combination here is covered by a paper or by you.</p>
								)
							)}
						</div>
					)}
				</aside>
			</div>

			<section
				className="coverage-panel"
				aria-labelledby={`${baseId}-compare-heading`}
			>
				<header className="coverage-panel-head">
					<div>
						<h2 id={`${baseId}-compare-heading`}>Related-work comparison</h2>
						<p>
							One row per paper, from the same passages, with your experiments
							as “This work”. Download it as a LaTeX table for the paper you are
							writing.
							{activeFilter &&
								` Only sources that name ${activeFilter.value} are listed.`}
						</p>
					</div>
					<button
						type="button"
						className="ghost-button toolbar-action"
						disabled={tableRows.length === 0 || tableFacets.length === 0}
						title="Download as a booktabs/tabularx LaTeX table with \cite keys from your BibTeX export"
						onClick={() =>
							onDownload(
								comparisonTableLatex(tableRows, tableFacets, keys),
								"application/x-tex;charset=utf-8",
								"regap-related-work-table.tex",
								"Downloaded the comparison table as LaTeX (regap-related-work-table.tex). Its \\cite keys match Paper library → BibTeX.",
							)
						}
					>
						<Download size={15} /> LaTeX table
					</button>
				</header>
				<fieldset
					className="gap-filter-controls coverage-facet-toggle"
					aria-label="Columns in the comparison table"
				>
					{FACET_IDS.filter((facet) => counts[facet] > 0).map((facet) => (
						<button
							key={facet}
							type="button"
							aria-pressed={tableFacets.includes(facet)}
							onClick={() =>
								setChosenTableFacets(
									tableFacets.includes(facet)
										? tableFacets.filter((item) => item !== facet)
										: FACET_IDS.filter(
												(item) => item === facet || tableFacets.includes(item),
											),
								)
							}
						>
							{FACETS[facet].plural}
						</button>
					))}
				</fieldset>
				{tableFacets.length > 0 && tableRows.length > 0 ? (
					<section
						className="coverage-compare-wrap"
						aria-label="Related-work comparison table"
					>
						<table className="coverage-compare">
							<thead>
								<tr>
									<th scope="col" className="coverage-compare-head">
										Work
									</th>
									{tableFacets.map((facet) => (
										<th
											key={facet}
											scope="col"
											className="coverage-compare-head"
										>
											{FACETS[facet].plural}
										</th>
									))}
								</tr>
							</thead>
							<tbody>
								{tableRows.map((row) => (
									<tr
										key={row.paper?.id ?? "this-work"}
										className={row.paper ? "" : "coverage-compare-ours"}
									>
										<th scope="row" className="coverage-compare-work">
											{row.paper ? (
												<button
													type="button"
													className="coverage-compare-paper"
													onClick={() =>
														row.paper && onSelectPaper(row.paper.id)
													}
													title={row.paper.title}
												>
													{row.label}
												</button>
											) : (
												<span className="coverage-compare-this">
													<Star
														size={12}
														className="coverage-compare-star"
														aria-hidden="true"
													/>{" "}
													This work
													<small className="coverage-compare-count">
														{plural(row.experiments?.length ?? 0, "experiment")}
													</small>
												</span>
											)}
										</th>
										{tableFacets.map((facet) => (
											<td key={facet} className="coverage-compare-cell">
												{row.values[facet].length ? (
													row.values[facet].join(", ")
												) : (
													<span className="coverage-none">—</span>
												)}
											</td>
										))}
									</tr>
								))}
							</tbody>
						</table>
					</section>
				) : (
					<p className="coverage-panel-note">
						Choose at least one column to build the table.
					</p>
				)}
			</section>

			<TermsPanel
				customTerms={customTerms}
				termFacet={termFacet}
				termLabel={termLabel}
				termError={termError}
				onFacet={setTermFacet}
				onLabel={(value) => {
					setTermLabel(value);
					setTermError(null);
				}}
				onSubmit={addTerm}
				onRemove={(term) =>
					setCustomTerms((previous) => previous.filter((item) => item !== term))
				}
			/>

			<p className="collection-footnote">
				<CircleHelp size={15} /> Tags come only from saved Method and Result
				passages, because claims and limitations often name what a paper did not
				test. An empty cell means no saved passage covers it, not that no paper
				anywhere does.
			</p>
		</div>
	);
}

function CellDetail({
	cell,
	rowFacet,
	columnFacet,
	gaps,
	filter,
	customTerms,
	dataReady,
	onClose,
	onSelectPaper,
	onSelectGap,
	onSelectExperiment,
	onDraft,
}: {
	cell: CoverageCell;
	rowFacet: FacetId;
	columnFacet: FacetId;
	gaps: Gap[];
	filter: CoverageFilter;
	customTerms: CustomTerm[];
	dataReady: boolean;
	onClose: () => void;
	onSelectPaper: (id: string) => void;
	onSelectGap: (id: string) => void;
	onSelectExperiment: (id: string) => void;
	onDraft: () => void;
}) {
	const highlight = (evidence: Evidence) =>
		findTermSpans(evidence.quote, [rowFacet, columnFacet], customTerms).filter(
			(span) =>
				(span.facet === rowFacet && span.value === cell.row) ||
				(span.facet === columnFacet && span.value === cell.column),
		);
	const linkedGaps = [
		...new Set(cell.experiments.map(({ experiment }) => experiment.gapId)),
	]
		.map((id) => gaps.find((gap) => gap.id === id))
		.filter((gap): gap is Gap => Boolean(gap));
	const summary =
		cell.state === "papers"
			? `Tested in ${plural(cell.papers.length, "paper")} of your library.`
			: cell.state === "both"
				? `Tested in ${plural(cell.papers.length, "paper")} and in ${plural(cell.experiments.length, "experiment")} of yours.`
				: cell.state === "ours"
					? `No paper in your library covers this pair. ${cell.experiments.length === 1 ? "Your experiment does" : `Your ${cell.experiments.length} experiments do`}.`
					: `No saved method or result passage${filter ? ` from a paper that names ${filter.value}` : ""} covers this pair. It is a candidate gap until a wider search finds prior work.`;

	return (
		<>
			<header className="coverage-detail-head">
				<span className="coverage-detail-kicker">
					{FACETS[rowFacet].label} × {FACETS[columnFacet].label}
				</span>
				<button
					type="button"
					className="icon-button"
					aria-label="Close cell details"
					onClick={onClose}
				>
					<X size={15} />
				</button>
			</header>
			<h3>
				{cell.row} <span aria-hidden="true">×</span>
				<span className="sr-only">with</span> {cell.column}
			</h3>
			<p className="coverage-detail-summary">{summary}</p>

			{cell.papers.map(({ paper, mentions }) => {
				const passages = [
					...(mentions[rowFacet][cell.row] ?? []),
					...(mentions[columnFacet][cell.column] ?? []),
				].filter(
					(evidence, index, list) =>
						list.findIndex((item) => item.id === evidence.id) === index,
				);
				return (
					<article key={paper.id} className="coverage-source">
						<button
							type="button"
							className="coverage-source-title"
							onClick={() => onSelectPaper(paper.id)}
						>
							{paper.title} <ArrowUpRight size={14} aria-hidden="true" />
						</button>
						{passages.map((evidence) => (
							<figure key={evidence.id} className="coverage-quote">
								<blockquote>
									<Highlighted
										text={evidence.quote}
										spans={highlight(evidence)}
									/>
								</blockquote>
								<CitationBadges paper={paper} evidence={evidence} />
							</figure>
						))}
					</article>
				);
			})}

			{cell.experiments.length > 0 && (
				<div className="coverage-experiments">
					<span className="coverage-detail-kicker">
						<FlaskConical size={13} aria-hidden="true" /> Your experiments
					</span>
					<ul>
						{cell.experiments.map(({ experiment }) => (
							<li key={experiment.id}>
								<button
									type="button"
									onClick={() => onSelectExperiment(experiment.id)}
								>
									{experiment.title}
								</button>
								<small>{statusLabels[experiment.status]}</small>
							</li>
						))}
					</ul>
				</div>
			)}

			{linkedGaps.map((gap) => (
				<button
					key={gap.id}
					type="button"
					className="ghost-button coverage-detail-action"
					onClick={() => onSelectGap(gap.id)}
				>
					Open the gap: {gap.title} <ArrowUpRight size={14} />
				</button>
			))}

			{cell.state === "empty" && (
				<>
					<button
						type="button"
						className="primary-button coverage-detail-action"
						onClick={onDraft}
						disabled={!dataReady}
					>
						<Plus size={15} /> Draft a candidate gap
					</button>
					<p className="coverage-detail-note">
						The draft cites the papers that cover {cell.row} or {cell.column},
						with the passages that say so. You edit it before it is saved.
					</p>
				</>
			)}
		</>
	);
}

function TermsPanel({
	customTerms,
	termFacet,
	termLabel,
	termError,
	onFacet,
	onLabel,
	onSubmit,
	onRemove,
}: {
	customTerms: CustomTerm[];
	termFacet: FacetId;
	termLabel: string;
	termError: string | null;
	onFacet: (facet: FacetId) => void;
	onLabel: (value: string) => void;
	onSubmit: (event: FormEvent<HTMLFormElement>) => void;
	onRemove: (term: CustomTerm) => void;
}) {
	const inputId = useId();
	return (
		<section
			className="coverage-panel coverage-terms"
			aria-labelledby={`${inputId}-heading`}
		>
			<header className="coverage-panel-head">
				<div>
					<h2 id={`${inputId}-heading`}>Your own terms</h2>
					<p>
						The built-in list knows common attacks, explainers, models, datasets
						and metrics. Add a name it misses, such as your lab’s own method,
						and passages that use it are tagged. Saved in this browser.
					</p>
				</div>
			</header>
			<form className="coverage-term-form" onSubmit={onSubmit}>
				<label className="sort-field">
					Type
					<select
						aria-label="Term type"
						value={termFacet}
						onChange={(event) => onFacet(event.target.value as FacetId)}
					>
						{FACET_IDS.map((facet) => (
							<option key={facet} value={facet}>
								{FACETS[facet].label}
							</option>
						))}
					</select>
				</label>
				<label className="sr-only" htmlFor={inputId}>
					Term name
				</label>
				<input
					id={inputId}
					value={termLabel}
					maxLength={40}
					placeholder="e.g. VisionDES"
					aria-invalid={termError ? true : undefined}
					aria-describedby={termError ? `${inputId}-error` : undefined}
					onChange={(event) => onLabel(event.target.value)}
				/>
				<button type="submit" className="ghost-button toolbar-action">
					<Plus size={15} /> Add term
				</button>
			</form>
			{termError && (
				<p className="coverage-term-error" id={`${inputId}-error`} role="alert">
					{termError}
				</p>
			)}
			{customTerms.length > 0 && (
				<ul className="coverage-term-list" aria-label="Your terms">
					{customTerms.map((term) => (
						<li key={`${term.facet}-${term.label}`}>
							<span>
								<small className="coverage-term-facet">
									{FACETS[term.facet].label}
								</small>{" "}
								{term.label}
							</span>
							<button
								type="button"
								className="coverage-term-remove"
								aria-label={`Remove ${term.label}`}
								onClick={() => onRemove(term)}
							>
								<X size={13} />
							</button>
						</li>
					))}
				</ul>
			)}
		</section>
	);
}
