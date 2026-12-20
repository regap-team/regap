"use client";

import {
	ArrowRight,
	ArrowUpRight,
	Bookmark,
	BookmarkCheck,
	BookOpen,
	Check,
	CheckCircle2,
	ChevronDown,
	ChevronRight,
	ChevronUp,
	CircleHelp,
	Command,
	Download,
	Eye,
	EyeOff,
	FileSearch,
	FileText,
	FileUp,
	FlaskConical,
	FolderSearch,
	GitCommitHorizontal,
	Grid3x3,
	Layers3,
	LayoutList,
	Menu,
	Moon,
	MoreHorizontal,
	Network,
	PanelRightClose,
	PanelRightOpen,
	Pencil,
	Plus,
	Printer,
	Search,
	Share2,
	Sparkles,
	Sun,
	Target,
	Trash2,
	Upload,
	Users,
	X,
} from "lucide-react";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { AddGapDialog } from "@/components/add-gap-dialog";
import { AtlasOverview } from "@/components/atlas-overview";
import {
	CaseStudyOverview,
	NextStepPanel,
	WelcomePanel,
} from "@/components/case-study-overview";
import { CoverageMatrixView } from "@/components/coverage-matrix";
import { EvidenceCheckPanel } from "@/components/evidence-check";
import { EvidencePanel } from "@/components/evidence-panel";
import { ExperimentResults } from "@/components/experiment-results";
import {
	buildExperimentSeries,
	ExperimentSeries,
} from "@/components/experiment-series";
import { ExperimentSetupCard } from "@/components/experiment-setup";
import { GapDiscussion } from "@/components/gap-discussion";
import { GapReviewPanel } from "@/components/gap-review-panel";
import { GapSuggestionsDialog } from "@/components/gap-suggestions-dialog";
import {
	flattenResults,
	GlobalSearchResults,
} from "@/components/global-search-results";
import { ImportBackupDialog } from "@/components/import-backup-dialog";
import {
	ImportRunsDialog,
	type RunImport,
} from "@/components/import-runs-dialog";
import { PaperKitPanel } from "@/components/paper-kit";
import { PaperSearchDialog } from "@/components/paper-search-dialog";
import { PdfReader } from "@/components/pdf-reader";
import { RelatedPapersDialog } from "@/components/related-papers-dialog";
import {
	isTeamLink,
	type TeamLink,
	TeamSyncDialog,
} from "@/components/team-sync-dialog";
import { TraceGraph } from "@/components/trace-graph";
import {
	TraceabilityPipeline,
	TraceStrip,
} from "@/components/traceability-pipeline";
import { VersionHistory } from "@/components/version-history";
import { useModalFocus } from "@/hooks/use-modal-focus";
import { usePersistentState } from "@/hooks/use-persistent-state";
import { CASE_STUDY_URL, pickFocusGap } from "@/lib/case-study";
import { papersToBibtex } from "@/lib/citations";
import type { GapDraft } from "@/lib/coverage";
import { demoGaps, demoPapers, type Gap, type Paper } from "@/lib/demo-data";
import {
	type EvidenceCheck,
	isEvidenceCheck,
	mergeEvidenceChecks,
} from "@/lib/evidence-check";
import type { ExperimentSetup } from "@/lib/experiment-setup";
import {
	currentGapReview,
	doiUrl,
	type Experiment,
	type ExperimentResult,
	type ExperimentStatus,
	gapReviewLabel,
	isAppearance,
	isBooleanSetting,
	isEvidence,
	isExperimentList,
	isGap,
	isGapList,
	isGapReview,
	isHttpUrl,
	isPaperList,
	isSavedIdList,
	isUserPaper,
	MAX_RESULTS_PER_EXPERIMENT,
	paperSourceUrl,
	parseWorkspaceExport,
	selectVisibleSamples,
	summarizeResults,
	WORKSPACE_EXPORT_VERSION,
	type WorkspaceExport,
} from "@/lib/research-data";
import type {
	Evidence,
	GapComment,
	GapReview,
	GapVersion,
} from "@/lib/research-models";
import { buildResearchReport } from "@/lib/research-report";
import { runTitle } from "@/lib/results-import";
import { findDuplicatePaper } from "@/lib/scholarly-search";
import { buildTraceReportHtml } from "@/lib/trace-report";
import { buildTraceChains } from "@/lib/traceability";
import {
	diffExperimentSnapshots,
	diffGapSnapshots,
	type ExperimentVersion,
	isGapComment,
	MAX_COMMENTS,
	restoreGapVersion,
	withExperimentVersion,
	withGapVersion,
} from "@/lib/version-history";
import { hashForView, type View, viewFromHash } from "@/lib/views";
import {
	describeMerge,
	mergeWorkspaces,
	type WorkspaceRecords,
} from "@/lib/workspace-merge";
import { type SearchHit, searchWorkspace } from "@/lib/workspace-search";

function isDisplayName(value: unknown): value is string {
	return typeof value === "string" && value.length <= 80;
}

type Inspection = { kind: "paper" | "gap"; id: string };
const navigation = [
	{ id: "overview", label: "Overview", icon: Layers3 },
	{ id: "library", label: "Paper library", icon: BookOpen },
	{ id: "coverage", label: "Coverage matrix", icon: Grid3x3 },
	{ id: "gaps", label: "Gap explorer", icon: FolderSearch },
	{ id: "experiments", label: "Experiments", icon: FlaskConical },
	{ id: "trace", label: "Traceability", icon: GitCommitHorizontal },
] as const;

const viewCopy: Record<
	View,
	{ eyebrow: string; title: string; description: string }
> = {
	overview: {
		eyebrow: "Overview",
		title: "Overview",
		description:
			"Your research question, the evidence behind it and the experiments that test it.",
	},
	library: {
		eyebrow: "Literature",
		title: "Paper library",
		description:
			"Papers you imported or added, with the passages you quoted from each. Imported metadata names its source; the quotes are yours to check.",
	},
	coverage: {
		eyebrow: "Coverage",
		title: "Coverage matrix",
		description:
			"Which combinations of attacks, explainers, models and datasets your papers have tested, read from the Method and Result passages you saved. An empty cell is a candidate gap.",
	},
	gaps: {
		eyebrow: "Discovery",
		title: "Gap explorer",
		description:
			"Candidate research questions, each linked to the passages that motivate it. A gap stays a hypothesis until it has been reviewed against related work.",
	},
	experiments: {
		eyebrow: "Validation",
		title: "Experiments",
		description:
			"Each plan states a hypothesis, a baseline and a metric. Logged results compare the original and the perturbed input side by side.",
	},
	trace: {
		eyebrow: "Provenance",
		title: "Traceability",
		description:
			"Every candidate gap traced from its papers and quoted passages to the experiments that test it.",
	},
};

function formatDate(value: string) {
	return new Date(value).toLocaleDateString("en-US", {
		month: "short",
		day: "numeric",
		year: "numeric",
	});
}

function PaperCard({
	paper,
	selected,
	onOpen,
}: {
	paper: Paper;
	selected: boolean;
	onOpen: (id: string) => void;
}) {
	const passages = paper.evidence?.length ?? 0;
	const checked = paper.evidence?.filter((item) => item.verified).length ?? 0;
	return (
		<button
			type="button"
			className={`paper-card ${selected ? "paper-card--active" : ""}`}
			onClick={() => onOpen(paper.id)}
			aria-pressed={selected}
		>
			<span className="paper-card-head">
				<span className="paper-card-icon">
					<BookOpen size={17} />
				</span>
				<span className="paper-card-year">{paper.year}</span>
				<ArrowUpRight size={17} className="paper-card-arrow" />
			</span>
			<span className="paper-card-venue">{paper.venue}</span>
			<span className="paper-card-title">{paper.title}</span>
			<span className="paper-card-authors">{paper.authors}</span>
			<span className="paper-card-summary">{paper.summary}</span>
			<span className="paper-card-foot">
				<span>
					{isUserPaper(paper)
						? paper.provenance
							? `Imported from ${paper.provenance.provider}`
							: "Your library"
						: "Illustrative source"}
					{passages > 0 &&
						` · ${passages} ${passages === 1 ? "passage" : "passages"}${checked === passages ? ", all source-checked" : ` (${checked} checked)`}`}
				</span>
				<span>
					Inspect source <ChevronRight size={14} />
				</span>
			</span>
		</button>
	);
}

function GapCard({
	gap,
	saved,
	onOpen,
	onToggleSaved,
	onCreateExperiment,
	compact = false,
}: {
	gap: Gap;
	saved: boolean;
	onOpen: (id: string) => void;
	onToggleSaved: (id: string) => void;
	onCreateExperiment: (id: string) => void;
	compact?: boolean;
}) {
	return (
		<article className={`gap-card ${compact ? "gap-card--compact" : ""}`}>
			<div className="gap-card-top">
				<span className="status-pill">
					<span />
					{gapReviewLabel(gap)}
				</span>
				<span className="gap-source-count">
					{gap.id.startsWith("gap-custom-") ? "Your candidate · " : ""}
					{gap.sourceIds.length} linked{" "}
					{gap.sourceIds.length === 1 ? "source" : "sources"}
				</span>
			</div>
			<button
				type="button"
				className="gap-title-button"
				onClick={() => onOpen(gap.id)}
			>
				{gap.title} <ArrowUpRight size={17} />
			</button>
			<p className="gap-description">{gap.description}</p>
			{!compact && (
				<div className="validation-note">
					<Target size={17} />
					<div>
						<strong>Next validation step</strong>
						<span>{gap.nextStep}</span>
					</div>
				</div>
			)}
			<div className="gap-actions">
				<button
					type="button"
					className={`quiet-button ${saved ? "quiet-button--saved" : ""}`}
					aria-pressed={saved}
					onClick={() => onToggleSaved(gap.id)}
				>
					{saved ? <BookmarkCheck size={16} /> : <Bookmark size={16} />}
					{saved ? "Shortlisted" : "Shortlist"}
				</button>
				<button
					type="button"
					className="text-action"
					onClick={() => onCreateExperiment(gap.id)}
				>
					Plan a test <ArrowRight size={15} />
				</button>
			</div>
		</article>
	);
}

function EmptySearch({ query }: { query: string }) {
	return (
		<div className="empty-state">
			<Search size={27} />
			<h3>No results for “{query}”</h3>
			<p>Try a different title, author, research topic, or keyword.</p>
		</div>
	);
}

export function ImmersiveWorkspace() {
	const [view, setView] = useState<View>("overview");
	const [query, setQuery] = useState("");
	const [sort, setSort] = useState<"newest" | "oldest" | "title">("newest");
	const [menuOpen, setMenuOpen] = useState(false);
	const [inspectorOpen, setInspectorOpen] = useState(false);
	const [inspection, setInspection] = useState<Inspection | null>({
		kind: "paper",
		id: "paper-1",
	});
	const [showAddPaper, setShowAddPaper] = useState(false);
	const [paperSearch, setPaperSearch] = useState<{
		query: string;
		autoSearch?: boolean;
	} | null>(null);
	const [showAddGap, setShowAddGap] = useState(false);
	const [gapToEdit, setGapToEdit] = useState<Gap | null>(null);
	const [showExperimentForm, setShowExperimentForm] = useState(false);
	const [showImportRuns, setShowImportRuns] = useState(false);
	const [showSuggestions, setShowSuggestions] = useState(false);
	const [gapDraft, setGapDraft] = useState<Partial<Gap> | null>(null);
	const [editingExperimentId, setEditingExperimentId] = useState<string | null>(
		null,
	);
	const [gapFilter, setGapFilter] = useState<
		"all" | "saved" | "traced" | "needs-evidence"
	>("all");
	const [paperFilter, setPaperFilter] = useState<
		"all" | "passages" | "unchecked" | "imported"
	>("all");
	const [traceFilter, setTraceFilter] = useState<
		"all" | "complete" | "incomplete"
	>("all");
	const [traceLayout, setTraceLayout] = useState<"graph" | "cards">("graph");
	const [importError, setImportError] = useState<string | null>(null);
	const [pendingImport, setPendingImport] = useState<{
		fileName: string;
		records: WorkspaceRecords;
	} | null>(null);
	const [notice, setNotice] = useState<string | null>(null);
	const [caseStudy, setCaseStudy] = useState<{
		loading: boolean;
		error: string | null;
	}>({ loading: false, error: null });
	const [pdfPaperId, setPdfPaperId] = useState<string | null>(null);
	const [relatedPaper, setRelatedPaper] = useState<Paper | null>(null);
	const [teamLink, setTeamLink] = usePersistentState<TeamLink | null>(
		"regap:team-link",
		null,
		isTeamLink,
	);
	const [showTeam, setShowTeam] = useState(false);
	const [displayName, setDisplayName] = usePersistentState<string>(
		"regap:display-name",
		"",
		isDisplayName,
	);
	const [appearance, setAppearance] = usePersistentState<"dark" | "light">(
		"regap:appearance:v1",
		"light",
		isAppearance,
	);
	const [showSamples, setShowSamples] = usePersistentState<boolean>(
		"regap:show-samples:v1",
		false,
		isBooleanSetting,
	);
	const [savedGapIds, setSavedGapIds, savedReady] = usePersistentState<
		string[]
	>("regap:saved-gaps:v1", [], isSavedIdList);
	const [customPapers, setCustomPapers, papersReady] = usePersistentState<
		Paper[]
	>("regap:papers:v1", [], isPaperList);
	const [customGaps, setCustomGaps, gapsReady] = usePersistentState<Gap[]>(
		"regap:gaps:v1",
		[],
		isGapList,
	);
	const [experiments, setExperiments, experimentsReady] = usePersistentState<
		Experiment[]
	>("regap:experiments:v1", [], isExperimentList);
	const [newPaperTitle, setNewPaperTitle] = useState("");
	const [newPaperAuthors, setNewPaperAuthors] = useState("");
	const [newPaperYear, setNewPaperYear] = useState(
		String(new Date().getFullYear()),
	);
	const [newPaperVenue, setNewPaperVenue] = useState("");
	const [newPaperSummary, setNewPaperSummary] = useState("");
	const [newPaperDoi, setNewPaperDoi] = useState("");
	const [newPaperUrl, setNewPaperUrl] = useState("");
	const [experimentGapId, setExperimentGapId] = useState(demoGaps[0]?.id ?? "");
	const [experimentTitle, setExperimentTitle] = useState("");
	const [experimentHypothesis, setExperimentHypothesis] = useState("");
	const [experimentBaseline, setExperimentBaseline] = useState("");
	const [experimentMetric, setExperimentMetric] = useState("");
	const searchRef = useRef<HTMLInputElement>(null);
	const importRef = useRef<HTMLInputElement>(null);
	// Per-card overrides; by default only the first of a long list is expanded.
	const [expandedExperiments, setExpandedExperiments] = useState<
		Record<string, boolean>
	>({});
	const paperTitleRef = useRef<HTMLInputElement>(null);
	const experimentTitleRef = useRef<HTMLInputElement>(null);
	const paperDialogRef = useModalFocus<HTMLDivElement>(
		() => setShowAddPaper(false),
		showAddPaper,
	);
	const experimentDialogRef = useModalFocus<HTMLDivElement>(
		() => setShowExperimentForm(false),
		showExperimentForm,
	);

	// Every record, including hidden samples. Used for integrity checks so that
	// hiding samples never changes what counts as a valid link.
	const allPapers = useMemo(
		() => [...customPapers, ...demoPapers],
		[customPapers],
	);
	const allGaps = useMemo(() => [...customGaps, ...demoGaps], [customGaps]);
	// What the workspace shows. Hidden samples that user records still point at
	// stay visible, so every saved link keeps resolving.
	const visibleSamples = useMemo(
		() =>
			selectVisibleSamples({
				showSamples,
				samplePapers: demoPapers,
				sampleGaps: demoGaps,
				customGaps,
				savedGapIds,
				experiments,
			}),
		[showSamples, customGaps, savedGapIds, experiments],
	);
	const papers = useMemo(
		() => [...customPapers, ...visibleSamples.papers],
		[customPapers, visibleSamples],
	);
	const gaps = useMemo(
		() => [...customGaps, ...visibleSamples.gaps],
		[customGaps, visibleSamples],
	);
	const normalizedQuery = query.trim().toLowerCase();
	const [searchOpen, setSearchOpen] = useState(false);
	const [searchIndex, setSearchIndex] = useState(-1);
	const searchResults = useMemo(
		() =>
			query.trim().length >= 2
				? searchWorkspace({ papers, gaps, experiments }, query)
				: null,
		[papers, gaps, experiments, query],
	);
	const searchHits = searchResults ? flattenResults(searchResults) : [];
	const showSearchResults = searchOpen && searchResults !== null;
	const filteredPapers = useMemo(() => {
		return papers
			.filter((paper) => {
				const passages = paper.evidence ?? [];
				if (paperFilter === "passages" && passages.length === 0) return false;
				if (
					paperFilter === "unchecked" &&
					!passages.some((evidence) => !evidence.verified)
				)
					return false;
				if (paperFilter === "imported" && !paper.provenance) return false;
				return `${paper.title} ${paper.authors} ${paper.summary} ${paper.venue}`
					.toLowerCase()
					.includes(normalizedQuery);
			})
			.sort((a, b) =>
				sort === "title"
					? a.title.localeCompare(b.title)
					: sort === "oldest"
						? a.year - b.year
						: b.year - a.year,
			);
	}, [papers, normalizedQuery, sort, paperFilter]);
	const traceChains = useMemo(
		() => buildTraceChains(papers, gaps, experiments),
		[papers, gaps, experiments],
	);
	const chainByGap = new Map(traceChains.map((chain) => [chain.gap.id, chain]));
	const gapMatchesFilter = (gap: Gap) => {
		const chain = chainByGap.get(gap.id);
		if (gapFilter === "saved") return savedGapIds.includes(gap.id);
		if (gapFilter === "traced") return chain?.completeStages.length === 4;
		if (gapFilter === "needs-evidence") return !chain?.evidence.length;
		return true;
	};
	const filteredGaps = gaps.filter(
		(gap) =>
			gapMatchesFilter(gap) &&
			`${gap.title} ${gap.description} ${gap.nextStep}`
				.toLowerCase()
				.includes(normalizedQuery),
	);
	const filteredExperiments = experiments.filter((experiment) =>
		`${experiment.title} ${experiment.hypothesis} ${experiment.metric}`
			.toLowerCase()
			.includes(normalizedQuery),
	);
	const experimentSeries = buildExperimentSeries(
		filteredExperiments,
		(gapId) =>
			allGaps.find((gap) => gap.id === gapId)?.title ?? "Linked candidate gap",
	);
	const selectedPaper =
		inspection?.kind === "paper"
			? papers.find((paper) => paper.id === inspection.id)
			: undefined;
	const selectedPaperSourceUrl = selectedPaper
		? paperSourceUrl(selectedPaper)
		: null;
	const selectedGap =
		inspection?.kind === "gap"
			? gaps.find((gap) => gap.id === inspection.id)
			: undefined;
	const shortlistedGaps = gaps.filter((gap) => savedGapIds.includes(gap.id));
	const filteredTraceChains = traceChains.filter(
		(chain) =>
			(traceFilter === "all" ||
				(traceFilter === "complete") === (chain.completeStages.length === 4)) &&
			[
				chain.gap.title,
				chain.gap.description,
				...chain.papers.map((paper) => `${paper.title} ${paper.authors}`),
				...chain.evidence.map(({ evidence }) => evidence.quote),
				...chain.experiments.map((experiment) => experiment.title),
			]
				.join(" ")
				.toLowerCase()
				.includes(normalizedQuery),
	);
	const selectedGapChain = selectedGap
		? traceChains.find((chain) => chain.gap.id === selectedGap.id)
		: undefined;
	const dataReady = papersReady && gapsReady && savedReady && experimentsReady;

	useEffect(() => {
		// Each page has its own address (#library, #experiments, …), so refresh,
		// Back and Forward keep the reader where they were.
		function syncFromAddress() {
			setView(viewFromHash(window.location.hash));
			setMenuOpen(false);
		}
		syncFromAddress();
		window.addEventListener("popstate", syncFromAddress);
		window.addEventListener("hashchange", syncFromAddress);
		return () => {
			window.removeEventListener("popstate", syncFromAddress);
			window.removeEventListener("hashchange", syncFromAddress);
		};
	}, []);

	useEffect(() => {
		// The inspector is part of the three-column layout on wide screens.
		if (window.matchMedia("(min-width: 1351px)").matches) {
			setInspectorOpen(true);
		}
	}, []);

	useEffect(() => {
		function onKeyDown(event: KeyboardEvent) {
			const element = event.target;
			const typing =
				element instanceof HTMLElement &&
				(element.matches("input,textarea,select") || element.isContentEditable);
			if (
				document.querySelector('[role="dialog"][aria-modal="true"]') &&
				event.key !== "Escape"
			)
				return;
			if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
				event.preventDefault();
				searchRef.current?.focus();
			}
			if (event.key === "/" && !typing) {
				event.preventDefault();
				searchRef.current?.focus();
			}
			if (event.key === "Escape") {
				setShowAddPaper(false);
				setShowAddGap(false);
				setShowExperimentForm(false);
				setMenuOpen(false);
				setInspectorOpen(false);
			}
		}
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, []);

	useEffect(() => {
		if (showAddPaper) paperTitleRef.current?.focus();
	}, [showAddPaper]);

	useEffect(() => {
		if (showExperimentForm) experimentTitleRef.current?.focus();
	}, [showExperimentForm]);

	function navigate(next: View) {
		const address = hashForView(next);
		if (window.location.hash !== address)
			window.history.pushState(
				null,
				"",
				address || `${window.location.pathname}${window.location.search}`,
			);
		// A new page starts at its top, not at the previous page's scroll position.
		if (next !== view) window.scrollTo({ top: 0 });
		setView(next);
		setNotice(null);
		setQuery("");
		setGapFilter("all");
		setPaperFilter("all");
		setTraceFilter("all");
		setMenuOpen(false);
		setInspectorOpen(false);
	}

	function showExperiment(id: string) {
		setExpandedExperiments((previous) => ({ ...previous, [id]: true }));
		navigate("experiments");
		window.requestAnimationFrame(() =>
			document
				.getElementById(`experiment-${id}`)
				?.scrollIntoView({ behavior: "smooth", block: "center" }),
		);
	}

	function pickSearchHit(hit: SearchHit) {
		setSearchOpen(false);
		setSearchIndex(-1);
		if (hit.kind === "paper" || hit.kind === "evidence") {
			navigate("library");
			inspectPaper(hit.kind === "paper" ? hit.id : hit.paperId);
			if (hit.kind === "evidence")
				// Wait for the inspector to render, then bring the passage into view.
				window.setTimeout(() => {
					const card = document.querySelector<HTMLElement>(
						`.regap-inspector [data-evidence-id="${CSS.escape(hit.id)}"]`,
					);
					if (!card) return;
					card.scrollIntoView({ behavior: "smooth", block: "center" });
					card.classList.add("evidence-card--flash");
					window.setTimeout(
						() => card.classList.remove("evidence-card--flash"),
						1800,
					);
				}, 120);
		} else if (hit.kind === "gap") {
			navigate("gaps");
			inspectGap(hit.id);
		} else showExperiment(hit.id);
		searchRef.current?.blur();
	}

	function viewShortlist() {
		navigate("gaps");
		setGapFilter("saved");
	}

	function inspectPaper(id: string) {
		setInspection({ kind: "paper", id });
		setInspectorOpen(true);
	}

	function inspectGap(id: string) {
		setInspection({ kind: "gap", id });
		setInspectorOpen(true);
	}

	function toggleSavedGap(id: string) {
		if (!dataReady) return;
		if (
			allGaps.some(
				(gap) => gap.id === id && currentGapReview(gap)?.decision === "reject",
			)
		) {
			window.alert(
				"Revise and review this rejected candidate before shortlisting it.",
			);
			return;
		}
		setSavedGapIds((previous) =>
			previous.includes(id)
				? previous.filter((item) => item !== id)
				: [...previous, id],
		);
	}

	function createGap(gap: Gap) {
		if (!dataReady || !isGap(gap)) return;
		if (
			customGaps.length >= 1000 &&
			!customGaps.some((item) => item.id === gap.id)
		) {
			window.alert(
				"The local gap collection is full. Export your records before adding more.",
			);
			return;
		}
		const author = displayName.trim() || undefined;
		setCustomGaps((previous) => {
			const existing = previous.find((item) => item.id === gap.id);
			const versioned = withGapVersion(existing, gap, { author });
			return existing
				? previous.map((item) => (item.id === gap.id ? versioned : item))
				: [versioned, ...previous];
		});
		setShowAddGap(false);
		setGapToEdit(null);
		setGapDraft(null);
		navigate("gaps");
		inspectGap(gap.id);
	}

	function importScholarlyPaper(paper: Paper): string {
		if (!dataReady) return "The library is still loading. Please try again.";
		if (!isPaperList([paper])) return "This paper could not be validated.";
		if (findDuplicatePaper(paper, allPapers))
			return "This paper is already in your library.";
		if (customPapers.length >= 1000)
			return "Your library is full. Export your records before adding more.";
		setCustomPapers((previous) =>
			findDuplicatePaper(paper, previous) ? previous : [paper, ...previous],
		);
		setInspection({ kind: "paper", id: paper.id });
		return `Imported “${paper.title}”.`;
	}

	function addEvidence(paperId: string, evidence: Evidence) {
		if (!dataReady || !isEvidence(evidence)) return;
		setCustomPapers((previous) =>
			previous.map((paper) =>
				paper.id === paperId && (paper.evidence?.length ?? 0) < 100
					? {
							...paper,
							evidence: [...(paper.evidence ?? []), evidence],
							limitation:
								evidence.kind === "limitation"
									? (evidence.note || evidence.quote).slice(0, 2000)
									: paper.limitation,
						}
					: paper,
			),
		);
	}

	function verifyEvidence(paperId: string, evidenceId: string) {
		if (!dataReady) return;
		setCustomPapers((previous) =>
			previous.map((paper) =>
				paper.id === paperId
					? {
							...paper,
							evidence: (paper.evidence ?? []).map((item) =>
								item.id === evidenceId ? { ...item, verified: true } : item,
							),
						}
					: paper,
			),
		);
	}

	function removeEvidence(paperId: string, evidenceId: string) {
		if (customGaps.some((gap) => gap.evidenceIds?.includes(evidenceId))) {
			window.alert(
				"This passage supports a candidate gap. Remove that gap before deleting its evidence.",
			);
			return;
		}
		if (
			customGaps.some((gap) =>
				gap.reviews?.some((review) => review.sourceIds.includes(paperId)),
			)
		) {
			window.alert(
				"This paper is part of a recorded review. Keep its evidence to preserve that review's context.",
			);
			return;
		}
		setCustomPapers((previous) =>
			previous.map((paper) =>
				paper.id === paperId
					? {
							...paper,
							evidence: (paper.evidence ?? []).filter(
								(item) => item.id !== evidenceId,
							),
							limitation:
								(paper.evidence ?? [])
									.filter(
										(item) =>
											item.id !== evidenceId && item.kind === "limitation",
									)
									.at(-1)?.note ||
								(paper.evidence ?? [])
									.filter(
										(item) =>
											item.id !== evidenceId && item.kind === "limitation",
									)
									.at(-1)
									?.quote.slice(0, 2000) ||
								"Not yet assessed. Read the source before identifying a limitation.",
						}
					: paper,
			),
		);
	}

	function saveGapReview(gapId: string, review: GapReview) {
		if (!dataReady || !isGapReview(review)) return;
		setCustomGaps((previous) =>
			previous.map((gap) =>
				gap.id === gapId && (gap.reviews?.length ?? 0) < 100
					? {
							...gap,
							confidence: "Evidence reviewed",
							reviews: [...(gap.reviews ?? []), review],
						}
					: gap,
			),
		);
		if (review.decision !== "retain")
			setSavedGapIds((previous) => previous.filter((id) => id !== gapId));
	}

	function saveEvidenceChecks(gapId: string, checks: EvidenceCheck[]) {
		if (!dataReady) return;
		const valid = checks.filter(isEvidenceCheck);
		if (!valid.length) return;
		// Advisory annotations: no new version and no change to updatedAt.
		setCustomGaps((previous) =>
			previous.map((gap) =>
				gap.id === gapId
					? {
							...gap,
							evidenceChecks: mergeEvidenceChecks(gap.evidenceChecks, valid),
						}
					: gap,
			),
		);
	}

	function postGapComment(gapId: string, comment: GapComment) {
		if (!dataReady || !isGapComment(comment)) return;
		setCustomGaps((previous) =>
			previous.map((gap) =>
				gap.id === gapId && (gap.comments?.length ?? 0) < MAX_COMMENTS
					? { ...gap, comments: [...(gap.comments ?? []), comment] }
					: gap,
			),
		);
	}

	function restoreGap(gapId: string, version: GapVersion) {
		const gap = customGaps.find((item) => item.id === gapId);
		if (!gap || !dataReady) return;
		if (
			!window.confirm(
				`Restore the version saved ${formatDate(version.savedAt)}? The current wording stays in the history.`,
			)
		)
			return;
		const restoredSources = version.snapshot.sourceIds.filter((id) =>
			allPapers.some((paper) => paper.id === id),
		);
		const restored = restoreGapVersion(gap, version, {
			paperIds: new Set(allPapers.map((paper) => paper.id)),
			evidenceIdsForPapers: new Set(
				allPapers
					.filter((paper) =>
						(restoredSources.length ? restoredSources : gap.sourceIds).includes(
							paper.id,
						),
					)
					.flatMap((paper) => (paper.evidence ?? []).map((item) => item.id)),
			),
		});
		setCustomGaps((previous) =>
			previous.map((item) =>
				item.id === gapId
					? withGapVersion(item, restored, {
							author: displayName.trim() || undefined,
							summary: `Restored the version from ${formatDate(version.savedAt)}`,
						})
					: item,
			),
		);
		setNotice(
			"Version restored. Its earlier review and approvals no longer apply.",
		);
	}

	function deleteGap(id: string) {
		const gap = customGaps.find((item) => item.id === id);
		if (!gap) return;
		if (experiments.some((experiment) => experiment.gapId === id)) {
			window.alert(
				"An experiment plan still references this gap. Delete that plan before removing its research question.",
			);
			return;
		}
		if (!window.confirm(`Remove “${gap.title}” from your workspace?`)) return;
		setCustomGaps((previous) => previous.filter((item) => item.id !== id));
		setSavedGapIds((previous) => previous.filter((item) => item !== id));
		setInspection(null);
		setInspectorOpen(false);
	}

	function startExperiment(id?: string) {
		if (!dataReady) return;
		if (
			allGaps.some(
				(gap) => gap.id === id && currentGapReview(gap)?.decision === "reject",
			)
		) {
			window.alert(
				"Revise and review this rejected candidate before planning an experiment.",
			);
			return;
		}
		setExperimentGapId(id ?? shortlistedGaps[0]?.id ?? gaps[0]?.id ?? "");
		setExperimentTitle("");
		setExperimentHypothesis("");
		setExperimentBaseline("");
		setExperimentMetric("");
		setEditingExperimentId(null);
		setShowExperimentForm(true);
	}

	function editExperiment(experiment: Experiment) {
		setExperimentGapId(experiment.gapId);
		setExperimentTitle(experiment.title);
		setExperimentHypothesis(experiment.hypothesis);
		setExperimentBaseline(experiment.baseline);
		setExperimentMetric(experiment.metric);
		setEditingExperimentId(experiment.id);
		setShowExperimentForm(true);
	}

	/** Apply a change to one experiment and record it as a new version. */
	function changeExperiment(
		id: string,
		change: (experiment: Experiment) => Experiment,
		summary?: string,
	) {
		const author = displayName.trim() || undefined;
		setExperiments((previous) =>
			previous.map((experiment) =>
				experiment.id === id
					? withExperimentVersion(experiment, change(experiment), {
							author,
							summary,
						})
					: experiment,
			),
		);
	}

	/** Create (or top up) one experiment per imported run. Returns an error message or null. */
	function importRuns(request: RunImport): string | null {
		if (!dataReady) return "The workspace is still loading.";
		const gap = allGaps.find((item) => item.id === request.gapId);
		if (!gap) return "Choose a gap for these runs.";
		if (currentGapReview(gap)?.decision === "reject")
			return "This gap was rejected. Revise and review it before adding experiments.";
		const author = displayName.trim() || undefined;
		const now = new Date().toISOString();
		let next = [...experiments];
		let created = 0;
		let added = 0;
		for (const run of request.runs) {
			const title = runTitle(run);
			const existing = next.find(
				(item) => item.gapId === gap.id && item.title === title,
			);
			if (existing) {
				const known = new Set((existing.results ?? []).map((r) => r.id));
				const fresh = run.results
					.filter((result) => !known.has(result.id))
					.slice(
						0,
						MAX_RESULTS_PER_EXPERIMENT - (existing.results?.length ?? 0),
					);
				if (!fresh.length) continue;
				added += fresh.length;
				next = next.map((item) =>
					item.id === existing.id
						? withExperimentVersion(
								item,
								{ ...item, results: [...(item.results ?? []), ...fresh] },
								{
									author,
									summary: `Imported ${fresh.length} results from ${request.source}`,
								},
							)
						: item,
				);
				continue;
			}
			created += 1;
			added += run.results.length;
			next = [
				withExperimentVersion(
					undefined,
					{
						id: `experiment-${crypto.randomUUID()}`,
						gapId: gap.id,
						title,
						hypothesis: request.hypothesis,
						baseline: request.baseline,
						metric: request.metric,
						status: "complete",
						createdAt: now,
						results: run.results,
					},
					{ author, summary: `Imported from ${request.source}` },
				),
				...next,
			];
		}
		if (next.length > 2000) return "The local experiment collection is full.";
		if (JSON.stringify(next).length > 3_500_000)
			return "These runs do not fit in this browser's storage. Import fewer runs or remove some heatmaps.";
		setExperiments(next);
		setShowImportRuns(false);
		navigate("experiments");
		setNotice(
			created || added
				? `Imported ${added} result${added === 1 ? "" : "s"}${created ? ` into ${created} new experiment${created === 1 ? "" : "s"}` : " into existing experiments"}.`
				: "Nothing new: every sample in these files is already recorded.",
		);
		return null;
	}

	function restoreExperiment(id: string, version: ExperimentVersion) {
		if (
			!window.confirm(
				`Restore the plan saved ${formatDate(version.savedAt)}? Recorded results are kept.`,
			)
		)
			return;
		changeExperiment(
			id,
			(experiment) => ({
				...experiment,
				title: version.snapshot.title,
				hypothesis: version.snapshot.hypothesis,
				baseline: version.snapshot.baseline,
				metric: version.snapshot.metric,
				status: version.snapshot.status,
			}),
			`Restored the plan from ${formatDate(version.savedAt)}`,
		);
	}

	function addPaper(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!dataReady) return;
		if (customPapers.length >= 1000) {
			window.alert(
				"The local paper library is full. Export your records before adding more.",
			);
			return;
		}
		const title = newPaperTitle.trim();
		if (!title) return;
		const year = Number(newPaperYear);
		if (!Number.isInteger(year) || year < 1900 || year > 2100) return;
		const sourceUrl = newPaperUrl.trim();
		if (sourceUrl && !isHttpUrl(sourceUrl)) {
			window.alert(
				"Enter a full source URL beginning with https:// or http://.",
			);
			return;
		}
		if (newPaperDoi.trim() && !doiUrl(newPaperDoi)) {
			window.alert("Enter a valid DOI, such as 10.1000/example.");
			return;
		}
		const paper: Paper = {
			id: `manual-${crypto.randomUUID()}`,
			title,
			authors: newPaperAuthors.trim() || "Unknown authors",
			year,
			doi: newPaperDoi.trim() || undefined,
			url: sourceUrl || undefined,
			venue: newPaperVenue.trim() || "Added manually",
			summary: newPaperSummary.trim() || "No abstract has been added yet.",
			limitation:
				"Not yet assessed. Read the source before identifying a limitation.",
		};
		if (findDuplicatePaper(paper, customPapers)) {
			window.alert(
				"This paper is already in your library. Inspect its existing record instead.",
			);
			return;
		}
		setCustomPapers((previous) => [paper, ...previous]);
		setNewPaperTitle("");
		setNewPaperAuthors("");
		setNewPaperVenue("");
		setNewPaperSummary("");
		setNewPaperDoi("");
		setNewPaperUrl("");
		setShowAddPaper(false);
		navigate("library");
		inspectPaper(paper.id);
	}

	function deletePaper(id: string) {
		const paper = customPapers.find((item) => item.id === id);
		if (!paper) return;
		if (
			allGaps.some(
				(gap) =>
					gap.sourceIds.includes(id) ||
					gap.reviews?.some((review) => review.sourceIds.includes(id)),
			)
		) {
			window.alert(
				"This paper supports a research gap. Remove that candidate gap before deleting its evidence.",
			);
			return;
		}
		if (!window.confirm(`Remove “${paper.title}” from your local library?`))
			return;
		setCustomPapers((previous) => previous.filter((item) => item.id !== id));
		setInspection(null);
		setInspectorOpen(false);
	}

	function addExperiment(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!dataReady) return;
		if (experiments.length >= 2000) {
			window.alert(
				"The local experiment collection is full. Export your records before adding more.",
			);
			return;
		}
		if (
			!experimentTitle.trim() ||
			!experimentHypothesis.trim() ||
			!experimentBaseline.trim() ||
			!experimentMetric.trim() ||
			!allGaps.some((gap) => gap.id === experimentGapId)
		)
			return;
		if (
			allGaps.some(
				(gap) =>
					gap.id === experimentGapId &&
					currentGapReview(gap)?.decision === "reject",
			)
		)
			return;
		if (editingExperimentId) {
			changeExperiment(editingExperimentId, (experiment) => ({
				...experiment,
				gapId: experimentGapId,
				title: experimentTitle.trim(),
				hypothesis: experimentHypothesis.trim(),
				baseline: experimentBaseline.trim(),
				metric: experimentMetric.trim(),
			}));
			setEditingExperimentId(null);
			setShowExperimentForm(false);
			return;
		}
		const experiment: Experiment = {
			id: `experiment-${crypto.randomUUID()}`,
			gapId: experimentGapId,
			title: experimentTitle.trim(),
			hypothesis: experimentHypothesis.trim(),
			baseline: experimentBaseline.trim(),
			metric: experimentMetric.trim(),
			status: "planned",
			createdAt: new Date().toISOString(),
		};
		setExperiments((previous) => [
			withExperimentVersion(undefined, experiment, {
				author: displayName.trim() || undefined,
			}),
			...previous,
		]);
		setShowExperimentForm(false);
		navigate("experiments");
	}

	function updateExperimentStatus(id: string, status: ExperimentStatus) {
		changeExperiment(id, (experiment) => ({ ...experiment, status }));
	}

	function saveExperimentSetup(
		id: string,
		setup: ExperimentSetup,
		summary: string,
	) {
		changeExperiment(id, (experiment) => ({ ...experiment, setup }), summary);
	}

	/** Returns false when the result would push saved experiments past a safe localStorage size. */
	function addExperimentResult(experimentId: string, result: ExperimentResult) {
		const next = experiments.map((experiment) =>
			experiment.id === experimentId
				? withExperimentVersion(
						experiment,
						{ ...experiment, results: [...(experiment.results ?? []), result] },
						{
							author: displayName.trim() || undefined,
							summary: `Recorded result ${result.sampleId}`,
						},
					)
				: experiment,
		);
		// localStorage commonly allows ~5M UTF-16 characters per origin, shared by all keys.
		if (JSON.stringify(next).length > 3_500_000) return false;
		setExperiments(next);
		return true;
	}

	function importExperimentResults(
		experimentId: string,
		results: ExperimentResult[],
		source?: string,
	) {
		const next = experiments.map((experiment) =>
			experiment.id === experimentId
				? withExperimentVersion(
						experiment,
						{
							...experiment,
							results: [...(experiment.results ?? []), ...results],
						},
						{
							author: displayName.trim() || undefined,
							summary: `Imported ${results.length} result${results.length === 1 ? "" : "s"}${source ? ` from ${source}` : ""}`,
						},
					)
				: experiment,
		);
		if (JSON.stringify(next).length > 3_500_000) return false;
		setExperiments(next);
		return true;
	}

	function removeExperimentResult(experimentId: string, resultId: string) {
		const removed = experiments
			.find((experiment) => experiment.id === experimentId)
			?.results?.find((result) => result.id === resultId);
		changeExperiment(
			experimentId,
			(experiment) => ({
				...experiment,
				results: (experiment.results ?? []).filter(
					(result) => result.id !== resultId,
				),
			}),
			removed ? `Removed result ${removed.sampleId}` : undefined,
		);
	}

	function removeExperiment(id: string) {
		if (!window.confirm("Delete this experiment plan?")) return;
		setExperiments((previous) =>
			previous.filter((experiment) => experiment.id !== id),
		);
	}

	function exportWorkspace() {
		if (!dataReady) return;
		const data: WorkspaceExport = {
			format: "regap-local-export",
			version: WORKSPACE_EXPORT_VERSION,
			exportedAt: new Date().toISOString(),
			customPapers,
			customGaps,
			savedGapIds,
			experiments,
		};
		const blob = new Blob([JSON.stringify(data, null, 2)], {
			type: "application/json",
		});
		const url = URL.createObjectURL(blob);
		const link = document.createElement("a");
		link.href = url;
		link.download = "regap-workspace.json";
		link.click();
		window.setTimeout(() => URL.revokeObjectURL(url), 0);
	}

	function downloadText(text: string, type: string, filename: string) {
		const url = URL.createObjectURL(new Blob([text], { type }));
		const link = document.createElement("a");
		link.href = url;
		link.download = filename;
		link.click();
		window.setTimeout(() => URL.revokeObjectURL(url), 0);
	}

	function downloadCoverage(
		text: string,
		type: string,
		filename: string,
		message: string,
	) {
		if (!dataReady) return;
		downloadText(text, type, filename);
		setNotice(message);
	}

	function draftCoverageGap(draft: GapDraft) {
		if (!dataReady) return;
		setGapToEdit(null);
		setGapDraft(draft);
		setShowAddGap(true);
	}

	function exportBibtex() {
		if (!dataReady) return;
		const list = filteredPapers.filter(isUserPaper);
		if (list.length === 0) return;
		downloadText(
			papersToBibtex(list),
			"application/x-bibtex;charset=utf-8",
			"regap-references.bib",
		);
		setNotice(
			`Exported ${list.length} ${list.length === 1 ? "reference" : "references"} as BibTeX (regap-references.bib).`,
		);
	}

	function openTraceReport() {
		if (!dataReady) return;
		const html = buildTraceReportHtml(filteredTraceChains, {
			generatedAt: new Date(),
		});
		const url = URL.createObjectURL(
			new Blob([html], { type: "text/html;charset=utf-8" }),
		);
		const opened = window.open(url, "_blank");
		if (!opened) {
			const link = document.createElement("a");
			link.href = url;
			link.download = "regap-traceability-report.html";
			link.click();
		}
		window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
	}

	function exportResearchNotebook() {
		if (!dataReady) return;
		const report = buildResearchReport({
			format: "regap-local-export",
			version: WORKSPACE_EXPORT_VERSION,
			exportedAt: new Date().toISOString(),
			customPapers,
			customGaps,
			savedGapIds,
			experiments,
		});
		const url = URL.createObjectURL(
			new Blob([report], { type: "text/markdown;charset=utf-8" }),
		);
		const link = document.createElement("a");
		link.href = url;
		link.download = "regap-research-notebook.md";
		link.click();
		window.setTimeout(() => URL.revokeObjectURL(url), 0);
	}

	function currentRecords(): WorkspaceRecords {
		return { customPapers, customGaps, savedGapIds, experiments };
	}

	function applyImport(records: WorkspaceRecords, message: string) {
		setCustomPapers(records.customPapers);
		setCustomGaps(records.customGaps);
		setSavedGapIds(records.savedGapIds);
		setExperiments(records.experiments);
		setInspectorOpen(false);
		setInspection(null);
		setPendingImport(null);
		navigate("overview");
		setNotice(message);
	}

	function mergePendingImport() {
		if (!pendingImport) return;
		try {
			const { workspace, report } = mergeWorkspaces(
				currentRecords(),
				pendingImport.records,
			);
			// Re-check every link in the combined workspace before saving it.
			parseWorkspaceExport(
				{
					format: "regap-local-export",
					version: 3,
					exportedAt: new Date().toISOString(),
					...workspace,
				},
				demoPapers.map((paper) => paper.id),
				demoGaps.map((gap) => gap.id),
			);
			applyImport(workspace, describeMerge(report));
		} catch (error) {
			setPendingImport(null);
			setImportError(
				error instanceof Error
					? `Could not merge this backup: ${error.message}`
					: "Could not merge this backup.",
			);
		}
	}

	async function importWorkspace(event: React.ChangeEvent<HTMLInputElement>) {
		const file = event.target.files?.[0];
		event.target.value = "";
		if (!file || !dataReady) return;
		setImportError(null);
		if (file.size > 5_000_000) {
			setImportError("This backup is too large (maximum 5 MB).");
			return;
		}
		try {
			const parsed: unknown = JSON.parse(await file.text());
			const imported = parseWorkspaceExport(
				parsed,
				demoPapers.map((paper) => paper.id),
				demoGaps.map((gap) => gap.id),
			);
			const records: WorkspaceRecords = {
				customPapers: imported.customPapers,
				customGaps: imported.customGaps,
				savedGapIds: imported.savedGapIds,
				experiments: imported.experiments,
			};
			const empty =
				customPapers.length === 0 &&
				customGaps.length === 0 &&
				experiments.length === 0 &&
				savedGapIds.length === 0;
			if (empty) applyImport(records, "Backup imported.");
			else setPendingImport({ fileName: file.name, records });
		} catch (error) {
			setImportError(
				error instanceof Error ? error.message : "Could not read this backup.",
			);
		}
	}

	async function openCaseStudy() {
		if (!dataReady || caseStudy.loading) return;
		setCaseStudy({ loading: true, error: null });
		try {
			const response = await fetch(CASE_STUDY_URL);
			if (!response.ok)
				throw new Error(
					`The case study could not be loaded (HTTP ${response.status}).`,
				);
			const imported = parseWorkspaceExport(
				await response.json(),
				demoPapers.map((paper) => paper.id),
				demoGaps.map((gap) => gap.id),
			);
			const records: WorkspaceRecords = {
				customPapers: imported.customPapers,
				customGaps: imported.customGaps,
				savedGapIds: imported.savedGapIds,
				experiments: imported.experiments,
			};
			const empty =
				customPapers.length === 0 &&
				customGaps.length === 0 &&
				experiments.length === 0 &&
				savedGapIds.length === 0;
			if (empty)
				applyImport(
					records,
					"Case study opened. It is now your workspace: edit it, export it or replace it.",
				);
			else setPendingImport({ fileName: "the case study", records });
			setCaseStudy({ loading: false, error: null });
		} catch (error) {
			setCaseStudy({
				loading: false,
				error:
					error instanceof Error
						? error.message
						: "The case study could not be loaded.",
			});
		}
	}

	const hasOwnRecords =
		customPapers.length > 0 || customGaps.length > 0 || experiments.length > 0;
	const focusGap = pickFocusGap(customGaps, experiments, savedGapIds);
	const ownPassages = customPapers.reduce(
		(sum, paper) => sum + (paper.evidence?.length ?? 0),
		0,
	);
	const content = viewCopy[view];

	return (
		<div className={`regap-app ${appearance === "light" ? "regap-light" : ""}`}>
			{menuOpen && (
				<button
					type="button"
					className="mobile-scrim"
					aria-label="Close navigation"
					onClick={() => setMenuOpen(false)}
				/>
			)}
			<div className="regap-layout">
				<aside
					className={`regap-sidebar ${menuOpen ? "regap-sidebar--open" : ""}`}
				>
					<div className="brand-row">
						<div className="brand-mark" aria-hidden="true">
							<span>R</span>
							<b>:</b>
						</div>
						<div className="brand-name">
							re<span>:</span>gap<small>Research gap workspace</small>
						</div>
						<button
							type="button"
							className="sidebar-mobile-close icon-button"
							aria-label="Close navigation"
							onClick={() => setMenuOpen(false)}
						>
							<X size={18} />
						</button>
					</div>
					<button
						type="button"
						className="workspace-switcher"
						onClick={() => {
							setMenuOpen(false);
							setShowTeam(true);
						}}
						disabled={!dataReady}
						title="Team workspace: sign in, create or join a team, and sync"
					>
						<span className="workspace-switcher-icon">
							{teamLink ? <Users size={18} /> : <Sparkles size={18} />}
						</span>
						<span className="workspace-switcher-text">
							<strong>
								{teamLink ? teamLink.teamName : "My research space"}
							</strong>
							<span className="workspace-switcher-sub">
								{teamLink
									? "Team workspace · sync"
									: "Personal · set up team sync"}
							</span>
						</span>
						<ChevronRight size={16} />
					</button>
					<p className="sidebar-section-label">WORKSPACE</p>
					<nav aria-label="Main navigation" className="sidebar-navigation">
						{navigation.map((item) => {
							const Icon = item.icon;
							return (
								<button
									key={item.id}
									type="button"
									aria-current={view === item.id ? "page" : undefined}
									onClick={() => navigate(item.id)}
									className={`sidebar-link ${view === item.id ? "sidebar-link--current" : ""}`}
								>
									<Icon size={19} />
									<span>{item.label}</span>
									{item.id === "gaps" && savedGapIds.length > 0 && (
										<small>{savedGapIds.length}</small>
									)}
									{item.id === "experiments" && experiments.length > 0 && (
										<small>{experiments.length}</small>
									)}
								</button>
							);
						})}
					</nav>
					<div className="sidebar-divider" />
					<p className="sidebar-section-label">QUICK ACCESS</p>
					<div className="sidebar-navigation">
						<button
							type="button"
							className="sidebar-link"
							onClick={viewShortlist}
						>
							<Bookmark size={19} />
							<span>Shortlisted gaps</span>
							<small>{savedGapIds.length}</small>
						</button>
						<button
							type="button"
							className="sidebar-link"
							aria-pressed={!showSamples}
							title={
								showSamples
									? "Hide the built-in illustrative papers and gaps. Your own records are not changed."
									: "Show the built-in illustrative papers and gaps again."
							}
							onClick={() => setShowSamples((previous) => !previous)}
						>
							{showSamples ? <EyeOff size={19} /> : <Eye size={19} />}
							<span>
								{showSamples ? "Hide sample data" : "Show sample data"}
							</span>
						</button>
						<button
							type="button"
							className="sidebar-link"
							disabled={!dataReady}
							onClick={exportWorkspace}
						>
							<Download size={19} />
							<span>Export workspace</span>
						</button>
						<button
							type="button"
							className="sidebar-link"
							disabled={!dataReady}
							onClick={exportResearchNotebook}
						>
							<Download size={17} />
							<span>Export research notebook</span>
						</button>
						<button
							type="button"
							className="sidebar-link"
							disabled={!dataReady}
							onClick={() => importRef.current?.click()}
						>
							<Upload size={19} />
							<span>Import backup</span>
						</button>
						<input
							ref={importRef}
							type="file"
							accept=".json,application/json"
							className="sr-only"
							aria-label="Select Re:Gap backup JSON"
							onChange={importWorkspace}
						/>
					</div>
					{importError && (
						<p className="import-error" role="alert">
							{importError}
						</p>
					)}
					<div className="sidebar-spacer" />
					<div className="sidebar-feature">
						<div className="sidebar-feature-orb">
							<Sparkles size={20} />
						</div>
						<strong>Good research asks better questions.</strong>
						<p>
							Every candidate gap is a hypothesis until the evidence is checked.
						</p>
						<button type="button" onClick={() => navigate("gaps")}>
							Explore candidates <ArrowUpRight size={14} />
						</button>
					</div>
					<div className="sidebar-footer">
						<span className="footer-avatar">R</span>
						<div>
							<strong>Re:Gap workspace</strong>
							<span className="sidebar-footer-status">
								Local research workspace
							</span>
						</div>
						<MoreHorizontal size={18} />
					</div>
				</aside>

				<div className="regap-content-column">
					<header className="regap-topbar">
						<div className="topbar-crumb">
							<button
								type="button"
								className="mobile-menu-button icon-button"
								aria-label="Open navigation"
								onClick={() => setMenuOpen(true)}
							>
								<Menu size={20} />
							</button>
							<span>{teamLink ? teamLink.teamName : "My workspace"}</span>
							<ChevronRight size={14} />
							<strong>
								{navigation.find((item) => item.id === view)?.label}
							</strong>
						</div>
						<div className="topbar-system">
							<span className="topbar-system-dot" aria-hidden="true" />
							{teamLink ? "Synced with your team" : "Saved in this browser"}
						</div>
						<div className="topbar-actions">
							<form
								className="global-search"
								aria-label="Search saved items and scholarly papers"
								onSubmit={(event) => {
									event.preventDefault();
									if (dataReady)
										setPaperSearch({
											query: query.trim(),
											autoSearch: query.trim().length >= 3,
										});
								}}
							>
								<button
									className="global-search-submit"
									type="submit"
									aria-label="Search scholarly papers online"
									disabled={!dataReady}
									title="Search scholarly papers online"
								>
									<Search size={17} />
								</button>
								<input
									ref={searchRef}
									type="search"
									role="combobox"
									value={query}
									onChange={(event) => {
										setQuery(event.target.value);
										setSearchOpen(true);
										setSearchIndex(-1);
									}}
									onFocus={() => setSearchOpen(true)}
									onBlur={() => setSearchOpen(false)}
									onKeyDown={(event) => {
										if (!showSearchResults) return;
										if (event.key === "ArrowDown" || event.key === "ArrowUp") {
											event.preventDefault();
											const count = searchHits.length;
											if (count === 0) return;
											setSearchIndex((current) =>
												event.key === "ArrowDown"
													? (current + 1) % count
													: (current - 1 + count) % count,
											);
										} else if (event.key === "Enter" && searchIndex >= 0) {
											const hit = searchHits[searchIndex];
											if (hit) {
												event.preventDefault();
												pickSearchHit(hit);
											}
										} else if (event.key === "Escape") {
											setSearchOpen(false);
										}
									}}
									aria-label="Search current section"
									aria-autocomplete="list"
									aria-expanded={showSearchResults}
									aria-controls="workspace-search-results"
									aria-activedescendant={
										showSearchResults && searchIndex >= 0
											? `workspace-search-results-option-${searchIndex}`
											: undefined
									}
									placeholder="Search…"
									title="Typing filters saved items and lists matches from papers, passages, gaps and experiments. Press Enter to search scholarly papers online."
								/>
								{showSearchResults && searchResults && (
									<GlobalSearchResults
										id="workspace-search-results"
										query={query.trim()}
										results={searchResults}
										activeIndex={searchIndex}
										onPick={pickSearchHit}
										onSearchOnline={() => {
											setSearchOpen(false);
											if (dataReady)
												setPaperSearch({
													query: query.trim(),
													autoSearch: query.trim().length >= 3,
												});
										}}
									/>
								)}
								<span>
									<Command size={12} /> K
								</span>
							</form>
							<button
								type="button"
								className="icon-button header-control"
								title="Toggle appearance"
								aria-label={
									appearance === "dark"
										? "Switch to light theme"
										: "Switch to dark theme"
								}
								onClick={() =>
									setAppearance((previous) =>
										previous === "dark" ? "light" : "dark",
									)
								}
							>
								{appearance === "dark" ? <Sun size={19} /> : <Moon size={19} />}
							</button>
							<button
								type="button"
								className="icon-button header-control"
								title="Toggle inspector"
								aria-label={inspectorOpen ? "Hide inspector" : "Show inspector"}
								onClick={() => setInspectorOpen((previous) => !previous)}
							>
								{inspectorOpen ? (
									<PanelRightClose size={19} />
								) : (
									<PanelRightOpen size={19} />
								)}
							</button>
							<button
								type="button"
								className="topbar-avatar"
								aria-label="My research workspace"
								onClick={() => navigate("overview")}
							>
								RG
							</button>
						</div>
					</header>

					<main className="regap-main">
						{notice && (
							<div className="workspace-notice" role="status">
								<CheckCircle2 size={16} />
								<span>{notice}</span>
								<button
									type="button"
									className="icon-button"
									aria-label="Dismiss notice"
									onClick={() => setNotice(null)}
								>
									<X size={15} />
								</button>
							</div>
						)}
						{view !== "overview" && (
							<div className="section-heading">
								<div>
									<p className="eyebrow">
										<span className="eyebrow-line" />
										{content.eyebrow}
									</p>
									<h1>{content.title}</h1>
									<p className="section-description">{content.description}</p>
								</div>
								<div className="section-action">
									<button
										type="button"
										className="ghost-button"
										disabled={!dataReady}
										onClick={() => setPaperSearch({ query: "" })}
									>
										<Search size={17} /> Find papers
									</button>
									{view === "gaps" ? (
										<button
											type="button"
											className="primary-button"
											disabled={!dataReady}
											onClick={() => setShowAddGap(true)}
										>
											<Plus size={17} /> New research gap
										</button>
									) : view === "experiments" ? (
										<button
											type="button"
											className="primary-button"
											onClick={() => startExperiment()}
											disabled={!dataReady}
										>
											<Plus size={17} /> New experiment
										</button>
									) : (
										<button
											type="button"
											className="primary-button"
											disabled={!dataReady}
											onClick={() => setShowAddPaper(true)}
										>
											<Plus size={17} /> Add a paper
										</button>
									)}
								</div>
							</div>
						)}

						{view === "overview" && dataReady && (
							<>
								{!hasOwnRecords ? (
									<WelcomePanel
										loading={caseStudy.loading}
										error={caseStudy.error}
										disabled={!dataReady}
										onOpenCaseStudy={openCaseStudy}
										onFindPapers={() => setPaperSearch({ query: "" })}
										onImportBackup={() => importRef.current?.click()}
									/>
								) : focusGap ? (
									<CaseStudyOverview
										gap={focusGap}
										papers={allPapers}
										experiments={experiments}
										onInspectGap={inspectGap}
										onOpenLibrary={() => navigate("library")}
										onOpenGaps={() => navigate("gaps")}
										onOpenExperiments={() => navigate("experiments")}
										onShowExperiment={showExperiment}
										onFindPapers={() => setPaperSearch({ query: "" })}
										onAddPaper={() => setShowAddPaper(true)}
										disabled={!dataReady}
									/>
								) : (
									<NextStepPanel
										papers={customPapers.length}
										passages={ownPassages}
										onOpenLibrary={() => navigate("library")}
										onNewGap={() => {
											navigate("gaps");
											setShowAddGap(true);
										}}
										onFindPapers={() => setPaperSearch({ query: "" })}
										disabled={!dataReady}
									/>
								)}
								{(hasOwnRecords || showSamples) && (
									<AtlasOverview
										variant="map"
										papers={papers}
										gaps={gaps}
										experiments={experiments}
										savedGapIds={savedGapIds}
										showSamples={showSamples}
										selectedId={inspection?.id ?? null}
										onSelectPaper={inspectPaper}
										onSelectGap={inspectGap}
										onSelectExperiment={() => navigate("experiments")}
										onAddPaper={() => setShowAddPaper(true)}
										onViewGaps={() => navigate("gaps")}
										onViewLibrary={() => navigate("library")}
									/>
								)}
							</>
						)}

						{view === "library" && (
							<>
								<div className="collection-toolbar">
									<div>
										<span className="collection-count">
											{filteredPapers.length}{" "}
											{filteredPapers.length === 1 ? "paper" : "papers"}
										</span>
										<span className="collection-subtitle">
											· {customPapers.length} added by you
										</span>
									</div>
									<fieldset
										className="gap-filter-controls"
										aria-label="Filter papers"
									>
										{(
											[
												["all", "All"],
												["passages", "With passages"],
												["unchecked", "Unchecked passages"],
												["imported", "Imported"],
											] as const
										).map(([value, label]) => (
											<button
												key={value}
												type="button"
												aria-pressed={paperFilter === value}
												onClick={() => setPaperFilter(value)}
											>
												{label}
											</button>
										))}
									</fieldset>
									<button
										type="button"
										className="ghost-button toolbar-action"
										onClick={exportBibtex}
										disabled={!filteredPapers.some(isUserPaper)}
										title="Download the papers in this list (your own, not samples) as a .bib file"
									>
										<Download size={15} /> BibTeX
									</button>
									<label className="sort-field">
										Sort by{" "}
										<select
											value={sort}
											onChange={(event) =>
												setSort(event.target.value as typeof sort)
											}
										>
											<option value="newest">Newest first</option>
											<option value="oldest">Oldest first</option>
											<option value="title">Title A–Z</option>
										</select>
									</label>
								</div>
								<div className="library-grid">
									{filteredPapers.map((paper) => (
										<PaperCard
											key={paper.id}
											paper={paper}
											selected={
												inspection?.kind === "paper" &&
												inspection.id === paper.id &&
												inspectorOpen
											}
											onOpen={inspectPaper}
										/>
									))}
								</div>
								{filteredPapers.length === 0 && <EmptySearch query={query} />}
								<p className="collection-footnote">
									<CircleHelp size={15} />{" "}
									{showSamples
										? "Illustrative papers are clearly labeled."
										: visibleSamples.papers.length +
													visibleSamples.gaps.length >
												0
											? "Sample data is hidden; samples that your own records still link to stay visible and labeled."
											: "Sample data is hidden."}{" "}
									Imported metadata identifies its provider; source passages
									still need your review.
								</p>
							</>
						)}

						{view === "coverage" && (
							<CoverageMatrixView
								papers={papers}
								experiments={experiments}
								gaps={gaps}
								dataReady={dataReady}
								onSelectPaper={inspectPaper}
								onSelectGap={inspectGap}
								onSelectExperiment={showExperiment}
								onDraftGap={draftCoverageGap}
								onOpenLibrary={() => navigate("library")}
								onDownload={downloadCoverage}
							/>
						)}

						{view === "gaps" && (
							<>
								<div className="collection-toolbar">
									<div>
										<span className="collection-count">
											{filteredGaps.length}{" "}
											{filteredGaps.length === 1 ? "candidate" : "candidates"}
										</span>
										<span className="collection-subtitle">
											· {savedGapIds.length} shortlisted
										</span>
									</div>
									<button
										type="button"
										className="ghost-button toolbar-action"
										disabled={!dataReady}
										onClick={() => setShowSuggestions(true)}
										title="Propose candidate gaps from the passages saved on your papers"
									>
										<Sparkles size={15} /> Suggest gaps
									</button>
									<fieldset
										className="gap-filter-controls"
										aria-label="Filter gaps"
									>
										<button
											type="button"
											aria-pressed={gapFilter === "all"}
											onClick={() => setGapFilter("all")}
										>
											All candidates
										</button>
										<button
											type="button"
											aria-pressed={gapFilter === "saved"}
											onClick={() => setGapFilter("saved")}
										>
											<Bookmark size={14} /> Shortlisted ({savedGapIds.length})
										</button>
										<button
											type="button"
											aria-pressed={gapFilter === "traced"}
											onClick={() => setGapFilter("traced")}
										>
											Fully traced
										</button>
										<button
											type="button"
											aria-pressed={gapFilter === "needs-evidence"}
											onClick={() => setGapFilter("needs-evidence")}
										>
											Needs evidence
										</button>
									</fieldset>
								</div>
								<div className="gaps-grid">
									{filteredGaps.map((gap) => (
										<GapCard
											key={gap.id}
											gap={gap}
											saved={savedGapIds.includes(gap.id)}
											onOpen={inspectGap}
											onToggleSaved={toggleSavedGap}
											onCreateExperiment={startExperiment}
										/>
									))}
								</div>
								{filteredGaps.length === 0 &&
									(gapFilter === "saved" && !normalizedQuery ? (
										<div className="empty-state">
											<Bookmark size={26} />
											<h3>No shortlisted gaps yet</h3>
											<p>Save candidate gaps to see them here.</p>
											<button
												type="button"
												className="ghost-button"
												onClick={() => setGapFilter("all")}
											>
												View all gaps
											</button>
										</div>
									) : (
										<EmptySearch query={query} />
									))}
								<div className="guidance-panel">
									<div className="guidance-icon">
										<CircleHelp size={21} />
									</div>
									<div>
										<h3>What makes a gap worth investigating?</h3>
										<p>
											A plausible gap is a starting hypothesis, not proof of
											originality. Compare against adjacent work, inspect
											primary sources, and specify a test that could disprove
											the idea.
										</p>
									</div>
								</div>
							</>
						)}

						{view === "trace" &&
							(filteredTraceChains.length === 0 && normalizedQuery ? (
								<EmptySearch query={query} />
							) : (
								<>
									{traceChains.length > 0 && (
										<div className="collection-toolbar">
											<div>
												<span className="collection-count">
													{filteredTraceChains.length}{" "}
													{filteredTraceChains.length === 1
														? "chain"
														: "chains"}
												</span>
												<span className="collection-subtitle">
													·{" "}
													{
														traceChains.filter(
															(chain) => chain.completeStages.length === 4,
														).length
													}{" "}
													fully traced
												</span>
											</div>
											<fieldset
												className="gap-filter-controls"
												aria-label="Filter research chains"
											>
												{(
													[
														["all", "All chains"],
														["complete", "Fully traced"],
														["incomplete", "Missing a stage"],
													] as const
												).map(([value, label]) => (
													<button
														key={value}
														type="button"
														aria-pressed={traceFilter === value}
														onClick={() => setTraceFilter(value)}
													>
														{label}
													</button>
												))}
											</fieldset>
											<fieldset
												className="gap-filter-controls trace-layout-toggle"
												aria-label="Trace layout"
											>
												<button
													type="button"
													aria-pressed={traceLayout === "graph"}
													onClick={() => setTraceLayout("graph")}
												>
													<Share2 size={14} aria-hidden="true" /> Graph
												</button>
												<button
													type="button"
													aria-pressed={traceLayout === "cards"}
													onClick={() => setTraceLayout("cards")}
												>
													<LayoutList size={14} aria-hidden="true" /> Cards
												</button>
											</fieldset>
											<button
												type="button"
												className="ghost-button toolbar-action"
												onClick={openTraceReport}
												disabled={filteredTraceChains.length === 0}
												title="Open a print-ready report of these chains (save it as PDF from the print dialog)"
											>
												<Printer size={15} /> Print report
											</button>
										</div>
									)}
									{traceLayout === "graph" ? (
										<TraceGraph
											chains={filteredTraceChains}
											onSelectPaper={inspectPaper}
											onSelectGap={inspectGap}
											onSelectExperiment={showExperiment}
										/>
									) : (
										<TraceabilityPipeline
											chains={filteredTraceChains}
											onSelectPaper={inspectPaper}
											onSelectGap={inspectGap}
											onSelectExperiment={showExperiment}
										/>
									)}
								</>
							))}

						{view === "experiments" && (
							<>
								<div className="collection-toolbar">
									<div>
										<span className="collection-count">
											{filteredExperiments.length} experiment{" "}
											{filteredExperiments.length === 1 ? "plan" : "plans"}
										</span>
										<span className="collection-subtitle">
											· saved locally in this browser
										</span>
									</div>
									<button
										type="button"
										className="ghost-button toolbar-action"
										disabled={!dataReady || gaps.length === 0}
										onClick={() => setShowImportRuns(true)}
										title="Create experiments from the results files an experiment script wrote"
									>
										<FileUp size={15} /> Import runs
									</button>
								</div>
								{experiments.length === 0 && !normalizedQuery ? (
									<div className="experiment-empty">
										<div className="experiment-empty-orbit">
											<FlaskConical size={40} />
										</div>
										<span className="eyebrow">FROM POSSIBILITY TO PROOF</span>
										<h2>Every discovery needs a test.</h2>
										<p>
											Pick a candidate gap, define what you expect to happen,
											choose the baseline you will compare against, and decide
											how you will measure the result.
										</p>
										<div className="experiment-empty-actions">
											<button
												type="button"
												className="primary-button"
												onClick={() => startExperiment()}
											>
												Create your first experiment <ArrowRight size={17} />
											</button>
											<button
												type="button"
												className="ghost-button"
												disabled={gaps.length === 0}
												onClick={() => setShowImportRuns(true)}
											>
												<FileUp size={15} /> Import runs from results files
											</button>
										</div>
									</div>
								) : (
									<>
										<ExperimentSeries
											groups={experimentSeries}
											onOpenExperiment={showExperiment}
											onOpenGap={inspectGap}
										/>
										<div className="experiments-list">
											{filteredExperiments.map((experiment, index) => {
												const expanded =
													expandedExperiments[experiment.id] ??
													(filteredExperiments.length <= 2 || index === 0);
												const summary = summarizeResults(
													experiment.results ?? [],
												);
												return (
													<article
														key={experiment.id}
														id={`experiment-${experiment.id}`}
														className={`experiment-card ${experiment.results?.length ? "experiment-card--with-results" : ""} ${expanded ? "" : "experiment-card--collapsed"}`}
													>
														<div className="experiment-card-head">
															<span className="experiment-icon">
																<FlaskConical size={20} />
															</span>
															<span className="experiment-date">
																{formatDate(experiment.createdAt)}
															</span>
															<label className="experiment-status-label">
																<span className="sr-only">
																	Status for {experiment.title}
																</span>
																<select
																	value={experiment.status}
																	onChange={(event) =>
																		updateExperimentStatus(
																			experiment.id,
																			event.target.value as ExperimentStatus,
																		)
																	}
																>
																	<option value="planned">Planned</option>
																	<option value="in-progress">
																		In progress
																	</option>
																	<option value="complete">Completed</option>
																</select>
															</label>
															<button
																type="button"
																className="icon-button experiment-delete"
																aria-label={`Delete ${experiment.title}`}
																onClick={() => removeExperiment(experiment.id)}
															>
																<Trash2 size={16} />
															</button>
														</div>
														<h2>{experiment.title}</h2>
														<button
															type="button"
															className="experiment-link"
															onClick={() => inspectGap(experiment.gapId)}
														>
															{allGaps.find(
																(gap) => gap.id === experiment.gapId,
															)?.title ?? "Linked candidate gap"}{" "}
															<ArrowUpRight size={14} />
														</button>
														{!expanded && (
															<p className="experiment-collapsed-summary">
																{summary.samples > 0 ? (
																	<>
																		<span>
																			{summary.samples}{" "}
																			{summary.samples === 1
																				? "result"
																				: "results"}
																		</span>
																		<span>
																			{(summary.flipRate * 100).toFixed(1)}%
																			prediction changed
																		</span>
																		{summary.meanSimilarity !== null && (
																			<span>
																				mean {summary.similarityMetric}{" "}
																				{summary.meanSimilarity.toFixed(3)}
																			</span>
																		)}
																	</>
																) : (
																	<span>No results recorded yet</span>
																)}
															</p>
														)}
														<button
															type="button"
															className="experiment-toggle"
															aria-expanded={expanded}
															aria-controls={`experiment-body-${experiment.id}`}
															onClick={() =>
																setExpandedExperiments((previous) => ({
																	...previous,
																	[experiment.id]: !expanded,
																}))
															}
														>
															{expanded ? (
																<>
																	Hide details <ChevronUp size={15} />
																</>
															) : (
																<>
																	Show hypothesis and results{" "}
																	<ChevronDown size={15} />
																</>
															)}
														</button>
														{expanded && (
															<div id={`experiment-body-${experiment.id}`}>
																<div className="experiment-fields">
																	<div>
																		<span>HYPOTHESIS</span>
																		<p>{experiment.hypothesis}</p>
																	</div>
																	<div>
																		<span>BASELINE</span>
																		<p>{experiment.baseline}</p>
																	</div>
																	<div>
																		<span>SUCCESS METRIC</span>
																		<p>{experiment.metric}</p>
																	</div>
																</div>
																<button
																	type="button"
																	className="ghost-button experiment-edit"
																	onClick={() => editExperiment(experiment)}
																>
																	<Pencil size={14} /> Edit plan
																</button>
																<ExperimentResults
																	experiment={experiment}
																	onAddResult={addExperimentResult}
																	onImportResults={importExperimentResults}
																	onRemoveResult={removeExperimentResult}
																/>
																<ExperimentSetupCard
																	experiment={experiment}
																	onSave={saveExperimentSetup}
																/>
																<VersionHistory
																	label="Plan history"
																	versions={experiment.history ?? []}
																	diff={(before, after) =>
																		diffExperimentSnapshots(
																			before.snapshot,
																			after.snapshot,
																		)
																	}
																	onRestore={(version) =>
																		restoreExperiment(experiment.id, version)
																	}
																/>
															</div>
														)}
													</article>
												);
											})}
										</div>
									</>
								)}
								{experiments.length > 0 && filteredExperiments.length === 0 && (
									<EmptySearch query={query} />
								)}
							</>
						)}
					</main>
					<footer className="app-bottom">
						<span>© Re:Gap · Research with evidence</span>
						<span>
							Local-first prototype <span className="footer-separator">·</span>{" "}
							<Check size={13} /> Your changes stay in this browser
						</span>
					</footer>
				</div>

				{inspectorOpen && (
					<button
						type="button"
						className="inspector-scrim"
						aria-label="Close source inspector"
						onClick={() => setInspectorOpen(false)}
					/>
				)}
				{inspectorOpen && (
					<aside className="regap-inspector" aria-label="Source inspector">
						<div className="inspector-heading">
							<div>
								<span className="inspector-overline">RESEARCH CONTEXT</span>
								<h2>Source inspector</h2>
							</div>
							<button
								type="button"
								className="icon-button"
								aria-label="Close source inspector"
								onClick={() => setInspectorOpen(false)}
							>
								<X size={19} />
							</button>
						</div>
						{selectedPaper && (
							<div className="inspector-inner">
								<div className="inspector-icon">
									<BookOpen size={23} />
								</div>
								<span className="inspector-type">
									PAPER · {selectedPaper.year}
								</span>
								<h3>{selectedPaper.title}</h3>
								<p className="inspector-authors">{selectedPaper.authors}</p>
								{selectedPaper.doi && (
									<p className="inspector-doi">DOI: {selectedPaper.doi}</p>
								)}
								{selectedPaperSourceUrl && (
									<a
										className="inspector-source-link"
										href={selectedPaperSourceUrl}
										target="_blank"
										rel="noopener noreferrer"
									>
										Open original source <ArrowUpRight size={16} />
									</a>
								)}
								<div className="inspector-divider" />
								<h4>Overview</h4>
								<p>{selectedPaper.summary}</p>
								<div className="inspector-divider" />
								<h4>Potential limitation</h4>
								<p>{selectedPaper.limitation}</p>
								{selectedPaper.provenance && (
									<p className="research-help">
										Metadata from{" "}
										<a
											href={selectedPaper.provenance.sourceId}
											target="_blank"
											rel="noopener noreferrer"
										>
											{selectedPaper.provenance.provider}
										</a>
										, retrieved{" "}
										{formatDate(selectedPaper.provenance.retrievedAt)}. Metadata
										is not a source check.
									</p>
								)}
								{isUserPaper(selectedPaper) && (
									<button
										type="button"
										className="ghost-button pdf-open-button"
										onClick={() => setPdfPaperId(selectedPaper.id)}
									>
										<FileText size={16} /> Open PDF reader
									</button>
								)}
								{isUserPaper(selectedPaper) && (
									<button
										type="button"
										className="ghost-button pdf-open-button"
										onClick={() => setRelatedPaper(selectedPaper)}
									>
										<Network size={16} /> Find related papers
									</button>
								)}
								{isUserPaper(selectedPaper) && (
									<EvidencePanel
										key={selectedPaper.id}
										paper={selectedPaper}
										onAdd={(evidence) =>
											addEvidence(selectedPaper.id, evidence)
										}
										onRemove={(id) => removeEvidence(selectedPaper.id, id)}
									/>
								)}
								<div className="inspector-divider" />
								<h4>Linked candidate gaps</h4>
								<div className="inspector-links">
									{gaps
										.filter((gap) => gap.sourceIds.includes(selectedPaper.id))
										.map((gap) => (
											<button
												key={gap.id}
												type="button"
												onClick={() => inspectGap(gap.id)}
											>
												{gap.title} <ArrowUpRight size={14} />
											</button>
										))}
									{!gaps.some((gap) =>
										gap.sourceIds.includes(selectedPaper.id),
									) && <p>No candidate gaps linked yet.</p>}
								</div>
								{isUserPaper(selectedPaper) ? (
									<button
										type="button"
										className="danger-button"
										onClick={() => deletePaper(selectedPaper.id)}
									>
										<Trash2 size={16} /> Remove from library
									</button>
								) : (
									<div className="inspector-disclaimer">
										<CircleHelp size={17} />
										<span>
											Illustrative record, not a real citation. Verify metadata
											and evidence before using it in research.
										</span>
									</div>
								)}
							</div>
						)}
						{selectedGap && (
							<div className="inspector-inner">
								<div className="inspector-icon inspector-icon--gap">
									<FolderSearch size={23} />
								</div>
								<span className="inspector-type">CANDIDATE RESEARCH GAP</span>
								<h3>{selectedGap.title}</h3>
								<span className="status-pill">
									<span />
									{gapReviewLabel(selectedGap)}
								</span>
								{selectedGapChain && <TraceStrip chain={selectedGapChain} />}
								<div className="inspector-divider" />
								<h4>Research question</h4>
								<p>{selectedGap.description}</p>
								<div className="inspector-divider" />
								<h4>What to check next</h4>
								<p>{selectedGap.nextStep}</p>
								<div className="inspector-divider" />
								<h4>Linked sources</h4>
								<div className="inspector-links">
									{selectedGap.sourceIds.map((id) => {
										const paper = allPapers.find((item) => item.id === id);
										return paper ? (
											<button
												key={id}
												type="button"
												onClick={() => inspectPaper(id)}
											>
												{paper.title}
												<ArrowUpRight size={14} />
											</button>
										) : null;
									})}
								</div>
								<EvidenceCheckPanel
									key={`check-${selectedGap.id}`}
									gap={selectedGap}
									papers={allPapers}
									onSave={
										selectedGap.id.startsWith("gap-custom-")
											? (checks) => saveEvidenceChecks(selectedGap.id, checks)
											: undefined
									}
								/>
								{selectedGap.id.startsWith("gap-custom-") && (
									<button
										type="button"
										className="ghost-button"
										onClick={() => {
											setGapToEdit(selectedGap);
											setShowAddGap(true);
										}}
									>
										Edit candidate gap
									</button>
								)}
								{selectedGap.id.startsWith("gap-custom-") && (
									<GapReviewPanel
										key={selectedGap.id}
										gap={selectedGap}
										papers={allPapers}
										onSave={(review) => saveGapReview(selectedGap.id, review)}
										onSearch={(query) =>
											setPaperSearch({ query, autoSearch: true })
										}
									/>
								)}
								{selectedGap.id.startsWith("gap-custom-") && (
									<GapDiscussion
										key={`discussion-${selectedGap.id}`}
										gap={selectedGap}
										displayName={displayName}
										onDisplayNameChange={setDisplayName}
										onPost={(comment) =>
											postGapComment(selectedGap.id, comment)
										}
										synced={teamLink !== null}
									/>
								)}
								{selectedGap.id.startsWith("gap-custom-") && (
									<VersionHistory
										label="Version history"
										versions={selectedGap.history ?? []}
										diff={(before, after) =>
											diffGapSnapshots(before.snapshot, after.snapshot)
										}
										onRestore={(version) => restoreGap(selectedGap.id, version)}
									/>
								)}
								{selectedGap.id.startsWith("gap-custom-") &&
									selectedGapChain && (
										<PaperKitPanel
											key={`kit-${selectedGap.id}`}
											chain={selectedGapChain}
											libraryPapers={customPapers}
										/>
									)}
								<button
									type="button"
									className="primary-button inspector-primary"
									onClick={() => startExperiment(selectedGap.id)}
								>
									Plan an experiment <ArrowRight size={16} />
								</button>
								<button
									type="button"
									className="quiet-button inspector-secondary"
									onClick={() => toggleSavedGap(selectedGap.id)}
								>
									{savedGapIds.includes(selectedGap.id) ? (
										<BookmarkCheck size={16} />
									) : (
										<Bookmark size={16} />
									)}
									{savedGapIds.includes(selectedGap.id)
										? "Remove from shortlist"
										: "Save to shortlist"}
								</button>
								{selectedGap.id.startsWith("gap-custom-") && (
									<button
										type="button"
										className="danger-button"
										onClick={() => deleteGap(selectedGap.id)}
									>
										<Trash2 size={16} /> Remove candidate gap
									</button>
								)}
							</div>
						)}
						{!selectedPaper && !selectedGap && (
							<div className="inspector-empty">
								<FileSearch size={30} />
								<p>Choose a paper or research gap to inspect its context.</p>
							</div>
						)}
					</aside>
				)}
			</div>

			{showSuggestions && (
				<GapSuggestionsDialog
					papers={customPapers}
					onUse={(suggestion) => {
						setGapToEdit(null);
						setGapDraft({
							title: suggestion.title,
							description: suggestion.question,
							nextStep: suggestion.nextStep,
							sourceIds: suggestion.paperIds,
							evidenceIds: suggestion.evidenceIds,
						});
						setShowSuggestions(false);
						setShowAddGap(true);
					}}
					onClose={() => setShowSuggestions(false)}
				/>
			)}
			{showAddGap && (
				<AddGapDialog
					key={gapToEdit?.id ?? (gapDraft ? "draft" : "new")}
					initialGap={gapToEdit}
					draft={gapDraft}
					papers={papers}
					onClose={() => {
						setShowAddGap(false);
						setGapToEdit(null);
						setGapDraft(null);
					}}
					onCreate={createGap}
				/>
			)}
			{relatedPaper && (
				<RelatedPapersDialog
					paper={relatedPaper}
					papers={allPapers}
					onImport={importScholarlyPaper}
					onClose={() => setRelatedPaper(null)}
				/>
			)}
			{showImportRuns && (
				<ImportRunsDialog
					gaps={gaps.filter(
						(gap) => currentGapReview(gap)?.decision !== "reject",
					)}
					initialGapId={shortlistedGaps[0]?.id}
					onImport={importRuns}
					onClose={() => setShowImportRuns(false)}
				/>
			)}
			{showTeam && (
				<TeamSyncDialog
					link={teamLink}
					local={currentRecords}
					onLinkChange={setTeamLink}
					onClose={() => setShowTeam(false)}
					onSynced={(outcome, team) => {
						setCustomPapers(outcome.workspace.customPapers);
						setCustomGaps(outcome.workspace.customGaps);
						setSavedGapIds(outcome.workspace.savedGapIds);
						setExperiments(outcome.workspace.experiments);
						const added =
							outcome.pulled.papers.added +
							outcome.pulled.gaps.added +
							outcome.pulled.experiments.added +
							outcome.pulled.passages.added +
							outcome.pulled.results.added;
						setNotice(
							added
								? `Synced with ${team.name}: ${describeMerge(outcome.pulled).replace(/^Merged /, "received ")}`
								: `Synced with ${team.name}. Your changes are saved for the team.`,
						);
					}}
				/>
			)}
			{pdfPaperId &&
				(() => {
					const paper = customPapers.find((item) => item.id === pdfPaperId);
					return paper ? (
						<PdfReader
							paper={paper}
							team={
								teamLink
									? { id: teamLink.teamId, name: teamLink.teamName }
									: null
							}
							onAddEvidence={(evidence) => addEvidence(paper.id, evidence)}
							onVerifyEvidence={(id) => verifyEvidence(paper.id, id)}
							onClose={() => setPdfPaperId(null)}
						/>
					) : null;
				})()}
			{pendingImport && (
				<ImportBackupDialog
					fileName={pendingImport.fileName}
					incoming={pendingImport.records}
					current={currentRecords()}
					onMerge={mergePendingImport}
					onReplace={() =>
						applyImport(
							pendingImport.records,
							"Workspace replaced with the imported backup.",
						)
					}
					onClose={() => setPendingImport(null)}
				/>
			)}
			{paperSearch && (
				<PaperSearchDialog
					papers={allPapers}
					initialQuery={paperSearch.query}
					autoSearch={paperSearch.autoSearch}
					onClose={() => setPaperSearch(null)}
					onImport={importScholarlyPaper}
				/>
			)}
			{showAddPaper && (
				<div className="modal-backdrop">
					<button
						type="button"
						className="modal-dismiss"
						aria-label="Close add paper dialog backdrop"
						onClick={() => setShowAddPaper(false)}
					/>
					<div
						ref={paperDialogRef}
						className="workspace-modal"
						role="dialog"
						aria-modal="true"
						aria-labelledby="add-paper-heading"
					>
						<div className="modal-head">
							<div>
								<span className="eyebrow">BUILD YOUR LIBRARY</span>
								<h2 id="add-paper-heading">Add a research paper</h2>
							</div>
							<button
								type="button"
								className="icon-button"
								aria-label="Close add paper dialog"
								onClick={() => setShowAddPaper(false)}
							>
								<X size={20} />
							</button>
						</div>
						<p className="modal-intro">
							Save source details in this browser. Metadata is not fetched or
							verified automatically.
						</p>
						<form className="workspace-form" onSubmit={addPaper}>
							<label>
								Paper title{" "}
								<input
									ref={paperTitleRef}
									required
									maxLength={300}
									value={newPaperTitle}
									onChange={(event) => setNewPaperTitle(event.target.value)}
									placeholder="Enter the full title"
								/>
							</label>
							<label>
								Authors{" "}
								<input
									maxLength={500}
									value={newPaperAuthors}
									onChange={(event) => setNewPaperAuthors(event.target.value)}
									placeholder="Names as listed in the paper"
								/>
							</label>
							<div className="form-columns">
								<label>
									Year{" "}
									<input
										type="number"
										min="1900"
										max="2100"
										required
										value={newPaperYear}
										onChange={(event) => setNewPaperYear(event.target.value)}
									/>
								</label>
								<label>
									Venue{" "}
									<input
										maxLength={300}
										value={newPaperVenue}
										onChange={(event) => setNewPaperVenue(event.target.value)}
										placeholder="Conference / journal"
									/>
								</label>
							</div>
							<label>
								Abstract or notes{" "}
								<textarea
									rows={3}
									maxLength={10000}
									value={newPaperSummary}
									onChange={(event) => setNewPaperSummary(event.target.value)}
									placeholder="Summarize the contribution, or paste a verified abstract..."
								/>
							</label>
							<label>
								DOI (optional)
								<input
									value={newPaperDoi}
									onChange={(event) => setNewPaperDoi(event.target.value)}
									placeholder="10.xxxx/..."
									maxLength={300}
								/>
							</label>
							<label>
								Source URL (optional)
								<input
									type="url"
									value={newPaperUrl}
									onChange={(event) => setNewPaperUrl(event.target.value)}
									placeholder="https://arxiv.org/abs/..."
									maxLength={1200}
								/>
							</label>
							<div className="modal-actions">
								<button
									type="button"
									className="ghost-button"
									onClick={() => setShowAddPaper(false)}
								>
									Cancel
								</button>
								<button type="submit" className="primary-button">
									<Plus size={17} /> Add to library
								</button>
							</div>
						</form>
					</div>
				</div>
			)}
			{showExperimentForm && (
				<div className="modal-backdrop">
					<button
						type="button"
						className="modal-dismiss"
						aria-label="Close experiment dialog backdrop"
						onClick={() => setShowExperimentForm(false)}
					/>
					<div
						ref={experimentDialogRef}
						className="workspace-modal"
						role="dialog"
						aria-modal="true"
						aria-labelledby="experiment-heading"
					>
						<div className="modal-head">
							<div>
								<span className="eyebrow">MAKE IT TESTABLE</span>
								<h2 id="experiment-heading">
									{editingExperimentId
										? "Edit experiment plan"
										: "Plan an experiment"}
								</h2>
							</div>
							<button
								type="button"
								className="icon-button"
								aria-label="Close experiment dialog"
								onClick={() => setShowExperimentForm(false)}
							>
								<X size={20} />
							</button>
						</div>
						<p className="modal-intro">
							A concrete test makes a research hypothesis easier to challenge
							and refine.
						</p>
						<form className="workspace-form" onSubmit={addExperiment}>
							<label>
								Linked gap{" "}
								<select
									value={experimentGapId}
									required
									onChange={(event) => setExperimentGapId(event.target.value)}
								>
									{gaps.map((gap) => (
										<option
											key={gap.id}
											value={gap.id}
											disabled={currentGapReview(gap)?.decision === "reject"}
										>
											{gap.title}
										</option>
									))}
								</select>
							</label>
							<label>
								Experiment title{" "}
								<input
									ref={experimentTitleRef}
									required
									maxLength={300}
									value={experimentTitle}
									onChange={(event) => setExperimentTitle(event.target.value)}
									placeholder="What are you testing?"
								/>
							</label>
							<label>
								Hypothesis{" "}
								<textarea
									rows={2}
									required
									maxLength={2000}
									value={experimentHypothesis}
									onChange={(event) =>
										setExperimentHypothesis(event.target.value)
									}
									placeholder="If we change X, then Y should improve because..."
								/>
							</label>
							<label>
								Baseline{" "}
								<input
									required
									maxLength={1000}
									value={experimentBaseline}
									onChange={(event) =>
										setExperimentBaseline(event.target.value)
									}
									placeholder="Existing method or control condition"
								/>
							</label>
							<label>
								Evaluation metric{" "}
								<input
									required
									maxLength={1000}
									value={experimentMetric}
									onChange={(event) => setExperimentMetric(event.target.value)}
									placeholder="e.g. Mean CAM SSIM on flipped predictions"
								/>
							</label>
							<div className="modal-actions">
								<button
									type="button"
									className="ghost-button"
									onClick={() => setShowExperimentForm(false)}
								>
									Cancel
								</button>
								<button type="submit" className="primary-button">
									<CheckCircle2 size={17} />{" "}
									{editingExperimentId
										? "Save changes"
										: "Save experiment plan"}
								</button>
							</div>
						</form>
					</div>
				</div>
			)}
		</div>
	);
}
