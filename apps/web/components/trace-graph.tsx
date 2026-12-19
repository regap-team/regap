"use client";

import {
	ArrowUpRight,
	BookOpen,
	FlaskConical,
	FolderSearch,
	Maximize2,
	Minus,
	Plus,
	Quote,
	X,
} from "lucide-react";
import {
	type KeyboardEvent,
	type PointerEvent,
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { VerdictBadge } from "@/components/citation-badge";
import {
	checkState,
	type EvidenceVerdict,
	verdictCounts,
} from "@/lib/evidence-check";
import { gapReviewLabel } from "@/lib/research-data";
import {
	citationLabel,
	evidenceKindLabels,
	type TraceChain,
	type TraceStage,
} from "@/lib/traceability";

type NodeKind = TraceStage;

type GraphNode = {
	key: string;
	kind: NodeKind;
	id: string;
	x: number;
	y: number;
	h: number;
	label: string;
	lines: string[];
	/** Indexes of chains this node belongs to. */
	chains: Set<number>;
	paperId?: string;
};

type EdgeTone = EvidenceVerdict | "plain" | "direct";

type GraphEdge = {
	key: string;
	from: string;
	to: string;
	chains: Set<number>;
	tone: EdgeTone;
	stale?: boolean;
};

const COL = 280;
const NODE_W = 212;
const GAP_Y = 16;
const HEIGHT: Record<NodeKind, number> = {
	paper: 70,
	evidence: 70,
	gap: 84,
	experiment: 62,
};
const COLUMN: Record<NodeKind, number> = {
	paper: 0,
	evidence: 1,
	gap: 2,
	experiment: 3,
};
const COLUMN_TITLES = ["Papers", "Evidence", "Gaps", "Experiments"];
const ICONS = {
	paper: BookOpen,
	evidence: Quote,
	gap: FolderSearch,
	experiment: FlaskConical,
} as const;
const statusLabels = {
	planned: "Planned",
	"in-progress": "In progress",
	complete: "Completed",
} as const;

/** Word-wrap into at most `lines` lines of about `width` characters. */
function wrap(text: string, width: number, lines: number): string[] {
	const words = text.replace(/\s+/g, " ").trim().split(" ");
	const out: string[] = [];
	let line = "";
	for (const word of words) {
		const next = line ? `${line} ${word}` : word;
		if (next.length <= width) {
			line = next;
			continue;
		}
		if (line) out.push(line);
		line = word.length > width ? `${word.slice(0, width - 1)}…` : word;
		if (out.length === lines) break;
	}
	if (out.length < lines && line) out.push(line);
	if (out.length > lines) out.length = lines;
	const used = out.join(" ").length;
	if (used < text.replace(/\s+/g, " ").trim().length && out.length) {
		const last = out[out.length - 1] as string;
		out[out.length - 1] =
			`${last.length >= width ? last.slice(0, width - 1) : last}…`;
	}
	return out;
}

function buildGraph(chains: TraceChain[]) {
	const nodes = new Map<string, GraphNode>();
	const edges = new Map<string, GraphEdge>();
	const columns: GraphNode[][] = [[], [], [], []];
	function node(
		kind: NodeKind,
		id: string,
		chain: number,
		make: () => Pick<GraphNode, "label" | "lines" | "paperId">,
	) {
		const key = `${kind}:${id}`;
		let item = nodes.get(key);
		if (!item) {
			item = {
				key,
				kind,
				id,
				x: COLUMN[kind] * COL,
				y: 0,
				h: HEIGHT[kind],
				chains: new Set(),
				...make(),
			};
			nodes.set(key, item);
			columns[COLUMN[kind]]?.push(item);
		}
		item.chains.add(chain);
		return item;
	}
	function edge(
		from: GraphNode,
		to: GraphNode,
		chain: number,
		tone: EdgeTone,
		stale = false,
	) {
		const key = `${from.key}>${to.key}`;
		let item = edges.get(key);
		if (!item) {
			item = {
				key,
				from: from.key,
				to: to.key,
				chains: new Set(),
				tone,
				stale,
			};
			edges.set(key, item);
		}
		item.chains.add(chain);
	}

	chains.forEach((chain, index) => {
		const gap = node("gap", chain.gap.id, index, () => ({
			label: gapReviewLabel(chain.gap),
			lines: wrap(chain.gap.title, 26, 3),
		}));
		const papersWithEvidence = new Set<string>();
		for (const { evidence, paper } of chain.evidence) {
			const paperNode = node("paper", paper.id, index, () => ({
				label: citationLabel(paper),
				lines: wrap(paper.title, 28, 2),
			}));
			const evidenceNode = node("evidence", evidence.id, index, () => ({
				label: `${evidenceKindLabels[evidence.kind]} · ${evidence.location}`,
				lines: wrap(`“${evidence.quote}”`, 32, 2),
				paperId: paper.id,
			}));
			papersWithEvidence.add(paper.id);
			edge(paperNode, evidenceNode, index, "plain");
			const state = checkState(chain.gap, evidence);
			edge(
				evidenceNode,
				gap,
				index,
				state.status === "unchecked" ? "plain" : state.check.verdict,
				state.status === "stale",
			);
		}
		for (const paper of chain.papers) {
			const paperNode = node("paper", paper.id, index, () => ({
				label: citationLabel(paper),
				lines: wrap(paper.title, 28, 2),
			}));
			if (!papersWithEvidence.has(paper.id))
				edge(paperNode, gap, index, "direct");
		}
		for (const experiment of chain.experiments) {
			const experimentNode = node("experiment", experiment.id, index, () => ({
				label: statusLabels[experiment.status],
				lines: wrap(experiment.title, 28, 2),
			}));
			edge(gap, experimentNode, index, "plain");
		}
	});

	layOut(columns, [...edges.values()], nodes);
	const all = [...nodes.values()];
	const top = Math.min(0, ...all.map((item) => item.y));
	for (const item of all) item.y -= top;
	const height = Math.max(0, ...all.map((item) => item.y + item.h));
	return {
		nodes: all,
		edges: [...edges.values()],
		width: 3 * COL + NODE_W,
		height: Math.max(height, 120),
		nodeByKey: nodes,
	};
}

/**
 * Stack the evidence column, then place every other node level with what it
 * connects to: a paper beside its quoted passages, a gap beside the passages
 * that motivate it, and a gap's experiments centred on the gap. Fewer edges
 * cross, and each paper sits next to its own quotes.
 */
function layOut(
	columns: GraphNode[][],
	edges: GraphEdge[],
	nodes: Map<string, GraphNode>,
) {
	const centre = (item: GraphNode) => item.y + item.h / 2;
	const linked = (key: string, kind: NodeKind) =>
		edges
			.flatMap((edgeItem) =>
				edgeItem.from === key
					? [edgeItem.to]
					: edgeItem.to === key
						? [edgeItem.from]
						: [],
			)
			.map((other) => nodes.get(other))
			.filter((other): other is GraphNode => other?.kind === kind);
	const mean = (items: GraphNode[]) =>
		items.length
			? items.reduce((sum, item) => sum + centre(item), 0) / items.length
			: undefined;
	/** Place a column top to bottom, each node as near its target as it fits. */
	function place(
		column: GraphNode[],
		target: (item: GraphNode) => number | undefined,
	) {
		const order = column
			.map((item, index) => ({ item, index, want: target(item) }))
			.sort(
				(a, b) =>
					(a.want ?? Number.POSITIVE_INFINITY) -
						(b.want ?? Number.POSITIVE_INFINITY) || a.index - b.index,
			);
		let bottom: number | null = null;
		for (const { item, want } of order) {
			const free = bottom === null ? null : bottom + GAP_Y;
			const wanted = want === undefined ? null : want - item.h / 2;
			item.y =
				wanted === null
					? (free ?? 0)
					: free === null
						? wanted
						: Math.max(wanted, free);
			bottom = item.y + item.h;
		}
	}

	const [papers = [], evidence = [], gaps = [], experiments = []] = columns;
	place(evidence, () => undefined);
	place(gaps, (gap) => mean(linked(gap.key, "evidence")));
	place(
		papers,
		(paper) =>
			mean(linked(paper.key, "evidence")) ?? mean(linked(paper.key, "gap")),
	);
	const step = HEIGHT.experiment + GAP_Y;
	place(experiments, (experiment) => {
		const [gap] = linked(experiment.key, "gap");
		if (!gap) return undefined;
		const siblings = linked(gap.key, "experiment");
		const index = siblings.indexOf(experiment);
		return centre(gap) + (index - (siblings.length - 1) / 2) * step;
	});
}

type View = { x: number; y: number; k: number };
const MIN_K = 0.25;
/** Below this scale node text is too small to read. */
const READABLE_K = 0.85;
/** Height of the column header band along the top of the canvas. */
const HEAD = 36;
const MAX_K = 2.5;
const PAD = 48;
const clampK = (k: number) => Math.min(MAX_K, Math.max(MIN_K, k));

export function TraceGraph({
	chains,
	onSelectPaper,
	onSelectGap,
	onSelectExperiment,
}: {
	chains: TraceChain[];
	onSelectPaper: (id: string) => void;
	onSelectGap: (id: string) => void;
	onSelectExperiment: (id: string) => void;
}) {
	const graph = useMemo(() => buildGraph(chains), [chains]);
	const wrapRef = useRef<HTMLDivElement>(null);
	const svgRef = useRef<SVGSVGElement>(null);
	const [size, setSize] = useState({ w: 0, h: 0 });
	const [view, setView] = useState<View | null>(null);
	const [selected, setSelected] = useState<string | null>(null);
	const [hovered, setHovered] = useState<string | null>(null);
	const pointers = useRef(new Map<number, { x: number; y: number }>());
	const drag = useRef<{
		x: number;
		y: number;
		view: View;
		moved: boolean;
		pinch?: number;
		nodeKey?: string | null;
	} | null>(null);

	/** The whole map, however small that makes it. */
	const fitView = useCallback((): View | null => {
		if (!size.w || !size.h) return null;
		const k = clampK(
			Math.min(
				(size.w - PAD * 2) / graph.width,
				(size.h - PAD * 2 - HEAD) / graph.height,
				1.15,
			),
		);
		return {
			k,
			x: (size.w - graph.width * k) / 2,
			y: HEAD + (size.h - HEAD - graph.height * k) / 2,
		};
	}, [size, graph]);

	/**
	 * The first view. A map too big to read whole opens at a readable scale,
	 * centred on the first gap, and the reader pans or presses Fit for the rest.
	 */
	const startView = useCallback((): View | null => {
		const whole = fitView();
		if (!whole || whole.k >= READABLE_K) return whole;
		const phone = size.w < 640;
		const k = phone ? 0.72 : clampK(Math.min(1, Math.max(READABLE_K, whole.k)));
		// On a phone, frame the evidence and gap columns; on a wider screen,
		// centre the map.
		const x = phone
			? size.w / 2 - (COL * 1.5 + NODE_W / 2) * k
			: (size.w - graph.width * k) / 2;
		const gap = graph.nodes.find((item) => item.kind === "gap");
		const focusY = gap ? gap.y + gap.h / 2 : graph.height / 2;
		const y = Math.min(
			HEAD + 20,
			Math.max(
				size.h - 20 - graph.height * k,
				HEAD + (size.h - HEAD) / 2 - focusY * k,
			),
		);
		return { k, x, y };
	}, [fitView, size, graph]);

	useEffect(() => {
		const element = wrapRef.current;
		if (!element) return;
		const observer = new ResizeObserver(([entry]) => {
			if (!entry) return;
			setSize({
				w: entry.contentRect.width,
				h: entry.contentRect.height,
			});
		});
		observer.observe(element);
		return () => observer.disconnect();
	}, []);

	// Reset the view when the data or the box size changes.
	useEffect(() => {
		setView(startView());
	}, [startView]);

	// Drop a selection that is no longer in the graph.
	useEffect(() => {
		if (selected && !graph.nodeByKey.has(selected)) setSelected(null);
	}, [graph, selected]);

	const zoomAt = useCallback((factor: number, cx: number, cy: number) => {
		setView((current) => {
			if (!current) return current;
			const k = clampK(current.k * factor);
			const ratio = k / current.k;
			return {
				k,
				x: cx - (cx - current.x) * ratio,
				y: cy - (cy - current.y) * ratio,
			};
		});
	}, []);

	useEffect(() => {
		const svg = svgRef.current;
		if (!svg) return;
		function onWheel(event: WheelEvent) {
			event.preventDefault();
			const box = (svg as SVGSVGElement).getBoundingClientRect();
			zoomAt(
				Math.exp(-event.deltaY * 0.0015),
				event.clientX - box.left,
				event.clientY - box.top,
			);
		}
		svg.addEventListener("wheel", onWheel, { passive: false });
		return () => svg.removeEventListener("wheel", onWheel);
	}, [zoomAt]);

	function local(event: PointerEvent) {
		const box = svgRef.current?.getBoundingClientRect();
		return {
			x: event.clientX - (box?.left ?? 0),
			y: event.clientY - (box?.top ?? 0),
		};
	}

	function onPointerDown(event: PointerEvent<SVGSVGElement>) {
		if (!view) return;
		const point = local(event);
		pointers.current.set(event.pointerId, point);
		const all = [...pointers.current.values()];
		const nodeKey =
			(event.target as Element)
				.closest("[data-node]")
				?.getAttribute("data-node") ?? null;
		drag.current = {
			x: point.x,
			y: point.y,
			view,
			nodeKey: all.length === 1 ? nodeKey : null,
			moved: all.length > 1 || (drag.current?.moved ?? false),
			pinch:
				all.length === 2
					? Math.hypot(
							(all[0]?.x ?? 0) - (all[1]?.x ?? 0),
							(all[0]?.y ?? 0) - (all[1]?.y ?? 0),
						)
					: undefined,
		};
	}

	function onPointerMove(event: PointerEvent<SVGSVGElement>) {
		const state = drag.current;
		if (!state || !pointers.current.has(event.pointerId)) return;
		const point = local(event);
		pointers.current.set(event.pointerId, point);
		const all = [...pointers.current.values()];
		if (all.length === 2 && state.pinch) {
			const [a, b] = all as [
				{ x: number; y: number },
				{ x: number; y: number },
			];
			const distance = Math.hypot(a.x - b.x, a.y - b.y);
			const cx = (a.x + b.x) / 2;
			const cy = (a.y + b.y) / 2;
			const k = clampK(state.view.k * (distance / state.pinch));
			const ratio = k / state.view.k;
			state.moved = true;
			setView({
				k,
				x: cx - (cx - state.view.x) * ratio,
				y: cy - (cy - state.view.y) * ratio,
			});
			return;
		}
		const dx = point.x - state.x;
		const dy = point.y - state.y;
		if (!state.moved && Math.abs(dx) + Math.abs(dy) > 4) {
			state.moved = true;
			event.currentTarget.setPointerCapture(event.pointerId);
		}
		if (state.moved)
			setView({ ...state.view, x: state.view.x + dx, y: state.view.y + dy });
	}

	function onPointerUp(event: PointerEvent<SVGSVGElement>) {
		pointers.current.delete(event.pointerId);
		const state = drag.current;
		if (pointers.current.size === 0) {
			// A tap on the background clears the selection.
			if (state && !state.moved) {
				const key = state.nodeKey ?? null;
				setSelected((current) => (key && key !== current ? key : null));
			}
			drag.current = null;
		} else if (state && view) {
			const [rest] = [...pointers.current.values()];
			drag.current = {
				x: rest?.x ?? 0,
				y: rest?.y ?? 0,
				view,
				moved: true,
			};
		}
	}

	function onNodeKey(event: KeyboardEvent, key: string) {
		if (event.key === "Enter" || event.key === " ") {
			event.preventDefault();
			setSelected((current) => (current === key ? null : key));
		}
	}

	const focus = selected ?? hovered;
	const lit = useMemo(() => {
		if (!focus) return null;
		const item = graph.nodeByKey.get(focus);
		if (!item) return null;
		const chainSet = item.chains;
		const nodes = new Set<string>();
		const edges = new Set<string>();
		// Evidence and papers light up only the parts of each chain that run
		// through them; gaps and experiments light their whole chain.
		for (const edgeItem of graph.edges) {
			if (![...edgeItem.chains].some((chain) => chainSet.has(chain))) continue;
			if (item.kind === "evidence") {
				const ownPaper = `paper:${item.paperId}`;
				const ok =
					edgeItem.from === item.key ||
					(edgeItem.from === ownPaper && edgeItem.to === item.key) ||
					edgeItem.from.startsWith("gap:");
				if (!ok) continue;
			}
			if (item.kind === "paper") {
				const from = graph.nodeByKey.get(edgeItem.from);
				const ok =
					edgeItem.from === item.key ||
					(from?.kind === "evidence" && from.paperId === item.id) ||
					edgeItem.from.startsWith("gap:");
				if (!ok) continue;
			}
			edges.add(edgeItem.key);
			nodes.add(edgeItem.from);
			nodes.add(edgeItem.to);
		}
		nodes.add(item.key);
		return { nodes, edges };
	}, [focus, graph]);

	const selectedNode = selected ? graph.nodeByKey.get(selected) : undefined;

	function open(nodeItem: GraphNode) {
		if (nodeItem.kind === "gap") onSelectGap(nodeItem.id);
		else if (nodeItem.kind === "experiment") onSelectExperiment(nodeItem.id);
		else if (nodeItem.kind === "paper") onSelectPaper(nodeItem.id);
		else if (nodeItem.paperId) onSelectPaper(nodeItem.paperId);
	}

	const legendVerdicts: { tone: EdgeTone; label: string }[] = [
		{ tone: "supports", label: "Supports" },
		{ tone: "weak", label: "Weak" },
		{ tone: "contradicts", label: "Contradicts" },
		{ tone: "plain", label: "Not checked" },
	];

	if (chains.length === 0)
		return (
			<div className="empty-state">
				<FolderSearch size={26} />
				<h3>No research chains yet</h3>
				<p>
					Create a candidate gap from papers and quoted passages to see its
					trace from source to experiment.
				</p>
			</div>
		);

	return (
		<section className="trace-graph" aria-label="Traceability graph">
			<div className="trace-graph-canvas" ref={wrapRef}>
				{/* biome-ignore lint/a11y/useSemanticElements: an SVG canvas cannot be a <fieldset>. */}
				<svg
					ref={svgRef}
					role="group"
					aria-label="Map of papers, evidence, gaps and experiments. Select a node to highlight its chain."
					onPointerDown={onPointerDown}
					onPointerMove={onPointerMove}
					onPointerUp={onPointerUp}
					onPointerCancel={onPointerUp}
					onKeyDown={(event) => {
						if (event.key === "Escape") setSelected(null);
					}}
				>
					<defs>
						<pattern
							id="trace-graph-dots"
							width="22"
							height="22"
							patternUnits="userSpaceOnUse"
						>
							<circle cx="1" cy="1" r="1" className="trace-graph-dot" />
						</pattern>
					</defs>
					<rect width="100%" height="100%" fill="url(#trace-graph-dots)" />
					{view && (
						<g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
							{graph.edges.map((edgeItem) => {
								const from = graph.nodeByKey.get(edgeItem.from);
								const to = graph.nodeByKey.get(edgeItem.to);
								if (!from || !to) return null;
								const x1 = from.x + NODE_W;
								const y1 = from.y + from.h / 2;
								const x2 = to.x;
								const y2 = to.y + to.h / 2;
								const mid = (x2 - x1) / 2;
								const on = lit?.edges.has(edgeItem.key);
								return (
									<path
										key={edgeItem.key}
										d={`M${x1},${y1} C${x1 + mid},${y1} ${x2 - mid},${y2} ${x2},${y2}`}
										className={`trace-graph-edge trace-graph-edge--${edgeItem.tone} ${edgeItem.stale ? "trace-graph-edge--stale" : ""} ${lit ? (on ? "is-lit" : "is-dim") : ""}`}
									/>
								);
							})}
							{graph.nodes.map((nodeItem) => {
								const Icon = ICONS[nodeItem.kind];
								const on = lit?.nodes.has(nodeItem.key);
								const isSelected = selected === nodeItem.key;
								return (
									// biome-ignore lint/a11y/useSemanticElements: SVG nodes cannot be <button>s.
									<g
										key={nodeItem.key}
										data-node={nodeItem.key}
										role="button"
										tabIndex={0}
										aria-pressed={isSelected}
										aria-label={`${nodeItem.kind}: ${nodeItem.lines.join(" ")}`}
										transform={`translate(${nodeItem.x} ${nodeItem.y})`}
										className={`trace-graph-node trace-graph-node--${nodeItem.kind} ${lit ? (on ? "is-lit" : "is-dim") : ""} ${isSelected ? "is-selected" : ""}`}
										onPointerEnter={() => setHovered(nodeItem.key)}
										onPointerLeave={() =>
											setHovered((current) =>
												current === nodeItem.key ? null : current,
											)
										}
										onKeyDown={(event) => onNodeKey(event, nodeItem.key)}
										onDoubleClick={() => open(nodeItem)}
									>
										<rect
											className="trace-graph-card"
											width={NODE_W}
											height={nodeItem.h}
											rx={10}
										/>
										<rect
											className="trace-graph-accent"
											x={0}
											y={10}
											width={3}
											height={nodeItem.h - 20}
											rx={1.5}
										/>
										<Icon
											x={14}
											y={11}
											width={13}
											height={13}
											className="trace-graph-icon"
										/>
										<text x={33} y={22} className="trace-graph-label">
											{nodeItem.label.length > 27
												? `${nodeItem.label.slice(0, 26)}…`
												: nodeItem.label}
										</text>
										{nodeItem.lines.map((line, index) => (
											<text
												// biome-ignore lint/suspicious/noArrayIndexKey: lines are fixed per node.
												key={index}
												x={14}
												y={42 + index * 16}
												className={`trace-graph-text ${nodeItem.kind === "evidence" ? "trace-graph-text--quote" : ""}`}
											>
												{line}
											</text>
										))}
									</g>
								);
							})}
						</g>
					)}
					{/* Column headers stay along the top while the map pans under them. */}
					{view && (
						<g className="trace-graph-head">
							<rect
								className="trace-graph-head-band"
								width="100%"
								height={HEAD}
							/>
							<line
								className="trace-graph-head-rule"
								x1={0}
								x2="100%"
								y1={HEAD - 0.5}
								y2={HEAD - 0.5}
							/>
							{view.k >= 0.36 &&
								COLUMN_TITLES.map((title, index) => (
									<text
										key={title}
										x={view.x + (index * COL + 2) * view.k}
										y={HEAD / 2 + 4}
										className={`trace-graph-coltitle trace-graph-coltitle--${["paper", "evidence", "gap", "experiment"][index]}`}
									>
										{title.toUpperCase()}
									</text>
								))}
						</g>
					)}
				</svg>
				<div className="trace-graph-controls">
					<button
						type="button"
						aria-label="Zoom in"
						onClick={() => zoomAt(1.25, size.w / 2, size.h / 2)}
					>
						<Plus size={16} />
					</button>
					<button
						type="button"
						aria-label="Zoom out"
						onClick={() => zoomAt(0.8, size.w / 2, size.h / 2)}
					>
						<Minus size={16} />
					</button>
					<button
						type="button"
						aria-label="Fit to view"
						onClick={() => setView(fitView())}
					>
						<Maximize2 size={15} />
					</button>
				</div>
				{!selectedNode && (
					<p className="trace-graph-hint">
						Click a gap to light up its chain · drag to pan · scroll or pinch to
						zoom
					</p>
				)}
				{selectedNode && (
					<NodeDetail
						node={selectedNode}
						chains={chains}
						onOpen={() => open(selectedNode)}
						onClose={() => setSelected(null)}
					/>
				)}
			</div>
			<ul className="trace-graph-legend" aria-label="Legend">
				{(["paper", "evidence", "gap", "experiment"] as const).map((kind) => (
					<li key={kind} className={`trace-graph-key trace-graph-key--${kind}`}>
						<i aria-hidden="true" />
						{kind === "evidence"
							? "Quoted evidence"
							: kind.charAt(0).toUpperCase() + kind.slice(1)}
					</li>
				))}
				<li className="trace-graph-legend-sep" aria-hidden="true" />
				<li className="trace-graph-legend-title">Evidence check</li>
				{legendVerdicts.map((item) => (
					<li
						key={item.tone}
						className={`trace-graph-line trace-graph-line--${item.tone}`}
					>
						<i aria-hidden="true" />
						{item.label}
					</li>
				))}
			</ul>
		</section>
	);
}

function NodeDetail({
	node,
	chains,
	onOpen,
	onClose,
}: {
	node: GraphNode;
	chains: TraceChain[];
	onOpen: () => void;
	onClose: () => void;
}) {
	const chainList = [...node.chains]
		.map((index) => chains[index])
		.filter((chain): chain is TraceChain => Boolean(chain));
	let body: ReactNode = null;
	let title = node.lines.join(" ");
	if (node.kind === "gap" && chainList[0]) {
		const chain = chainList[0];
		const counts = verdictCounts(
			chain.gap,
			chain.evidence.map((item) => item.evidence),
		);
		title = chain.gap.title;
		body = (
			<dl className="trace-graph-stats">
				<div>
					<dt>Papers</dt>
					<dd>{chain.papers.length}</dd>
				</div>
				<div>
					<dt>Passages</dt>
					<dd>{chain.evidence.length}</dd>
				</div>
				<div>
					<dt>Supporting</dt>
					<dd>
						{counts.supports}
						{counts.unchecked === chain.evidence.length && (
							<small> not checked</small>
						)}
					</dd>
				</div>
				<div>
					<dt>Experiments</dt>
					<dd>{chain.experiments.length}</dd>
				</div>
			</dl>
		);
	} else if (node.kind === "evidence") {
		const found = chains
			.flatMap((chain) =>
				chain.evidence
					.filter((item) => item.evidence.id === node.id)
					.map((item) => ({ ...item, chain })),
			)
			.at(0);
		if (found) {
			title = `${citationLabel(found.paper)} · ${found.evidence.location}`;
			body = (
				<>
					<blockquote>“{found.evidence.quote}”</blockquote>
					{chainList.map((chain) => {
						const state = checkState(chain.gap, found.evidence);
						return (
							<div key={chain.gap.id} className="trace-graph-verdict">
								<span className="trace-graph-verdict-for">
									For “{chain.gap.title}”
								</span>
								{state.status === "unchecked" ? (
									<em>Not checked yet. Open the gap and run Check with AI.</em>
								) : (
									<>
										<VerdictBadge state={state} />
										<p>{state.check.reason}</p>
									</>
								)}
							</div>
						);
					})}
				</>
			);
		}
	} else {
		body = (
			<p>
				Part of {chainList.length} research chain
				{chainList.length === 1 ? "" : "s"}:{" "}
				{chainList.map((chain) => chain.gap.title).join("; ")}
			</p>
		);
	}
	const Icon = ICONS[node.kind];
	return (
		<aside
			className={`trace-graph-detail trace-graph-detail--${node.kind}`}
			aria-live="polite"
		>
			<header>
				<span>
					<Icon size={13} aria-hidden="true" />
					{node.kind === "evidence" ? "Evidence" : node.label}
				</span>
				<button type="button" aria-label="Clear selection" onClick={onClose}>
					<X size={14} />
				</button>
			</header>
			<h4>{title}</h4>
			{body}
			<button type="button" className="ghost-button" onClick={onOpen}>
				Open in inspector <ArrowUpRight size={14} />
			</button>
		</aside>
	);
}
