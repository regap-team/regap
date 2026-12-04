"use client";

import { ArrowUpRight, ChartNoAxesColumn } from "lucide-react";
import { formatEpsilon } from "@/components/experiment-results";
import {
	type Experiment,
	type ResultSummary,
	summarizeResults,
} from "@/lib/research-data";

type SeriesRow = {
	experiment: Experiment;
	summary: ResultSummary;
	/** The single attack setting shared by every logged result, if there is one. */
	setting: { attack: string; epsilon: number } | null;
};

export type ExperimentSeriesGroup = {
	gapId: string;
	gapTitle: string;
	rows: SeriesRow[];
};

function sharedSetting(experiment: Experiment) {
	const results = experiment.results ?? [];
	const first = results[0];
	if (!first) return null;
	const same = results.every(
		(result) =>
			result.attack === first.attack &&
			Math.abs(result.epsilon - first.epsilon) < 1e-9,
	);
	return same ? { attack: first.attack, epsilon: first.epsilon } : null;
}

/**
 * Group experiments that test the same gap and have logged results, so a
 * sweep (e.g. FGSM at several ε) can be read as one series. Only groups with
 * at least two such experiments are returned.
 */
export function buildExperimentSeries(
	experiments: Experiment[],
	gapTitle: (gapId: string) => string,
): ExperimentSeriesGroup[] {
	const byGap = new Map<string, SeriesRow[]>();
	for (const experiment of experiments) {
		if (!experiment.results?.length) continue;
		const rows = byGap.get(experiment.gapId) ?? [];
		rows.push({
			experiment,
			summary: summarizeResults(experiment.results),
			setting: sharedSetting(experiment),
		});
		byGap.set(experiment.gapId, rows);
	}
	return [...byGap.entries()]
		.filter(([, rows]) => rows.length >= 2)
		.map(([gapId, rows]) => ({
			gapId,
			gapTitle: gapTitle(gapId),
			rows: rows.sort((a, b) => {
				if (a.setting && b.setting && a.setting.attack === b.setting.attack)
					return a.setting.epsilon - b.setting.epsilon;
				return a.experiment.title.localeCompare(b.experiment.title);
			}),
		}));
}

const percent = (value: number) => `${(value * 100).toFixed(1)}%`;

function signedPoints(value: number) {
	const points = value * 100;
	return `${points > 0 ? "+" : points < 0 ? "−" : "±"}${Math.abs(points).toFixed(1)} pts`;
}

function Meter({
	value,
	tone,
	label,
}: {
	value: number;
	tone: "flip" | "similarity";
	label: string;
}) {
	const clamped = Math.max(0, Math.min(1, value));
	return (
		<span className={`series-meter series-meter--${tone}`}>
			<span className="series-meter-track" aria-hidden="true">
				<span
					className="series-meter-fill"
					style={{ width: `${clamped * 100}%` }}
				/>
			</span>
			<span className="series-meter-value">{label}</span>
		</span>
	);
}

export function ExperimentSeries({
	groups,
	onOpenExperiment,
	onOpenGap,
}: {
	groups: ExperimentSeriesGroup[];
	onOpenExperiment: (id: string) => void;
	onOpenGap: (id: string) => void;
}) {
	if (groups.length === 0) return null;
	return (
		<div className="series-stack">
			{groups.map((group) => {
				const metric =
					group.rows.find((row) => row.summary.similarityMetric)?.summary
						.similarityMetric ?? null;
				const totalSamples = group.rows.reduce(
					(sum, row) => sum + row.summary.samples,
					0,
				);
				return (
					<section
						key={group.gapId}
						className="series-panel"
						aria-labelledby={`series-${group.gapId}`}
					>
						<header className="series-head">
							<span className="series-icon" aria-hidden="true">
								<ChartNoAxesColumn size={18} />
							</span>
							<div>
								<span className="result-kicker">
									SIDE-BY-SIDE · {group.rows.length} EXPERIMENTS
								</span>
								<h2 id={`series-${group.gapId}`}>
									Compare results across runs
								</h2>
								<button
									type="button"
									className="experiment-link"
									onClick={() => onOpenGap(group.gapId)}
								>
									{group.gapTitle} <ArrowUpRight size={14} />
								</button>
							</div>
						</header>
						<div className="series-table-wrap">
							<table className="series-table">
								<caption className="sr-only">
									Logged results for each experiment linked to {group.gapTitle}
								</caption>
								<thead>
									<tr>
										<th scope="col">Setting</th>
										<th scope="col">Samples</th>
										<th scope="col">Prediction changed</th>
										<th scope="col">Mean confidence shift</th>
										<th scope="col">
											Mean heatmap similarity{metric ? ` (${metric})` : ""}
										</th>
										<th scope="col">
											<span className="sr-only">Open</span>
										</th>
									</tr>
								</thead>
								<tbody>
									{group.rows.map((row) => (
										<tr key={row.experiment.id}>
											<th scope="row">
												{row.setting ? (
													<>
														<span className="series-setting">
															{row.setting.attack}
														</span>
														<strong>
															ε = {formatEpsilon(row.setting.epsilon)}
														</strong>
													</>
												) : (
													<strong>{row.experiment.title}</strong>
												)}
											</th>
											<td className="series-num">{row.summary.samples}</td>
											<td>
												<Meter
													tone="flip"
													value={row.summary.flipRate}
													label={percent(row.summary.flipRate)}
												/>
											</td>
											<td className="series-num">
												{signedPoints(row.summary.meanConfidenceShift)}
											</td>
											<td>
												{row.summary.meanSimilarity === null ? (
													"—"
												) : (
													<Meter
														tone="similarity"
														value={row.summary.meanSimilarity}
														label={row.summary.meanSimilarity.toFixed(3)}
													/>
												)}
											</td>
											<td>
												<button
													type="button"
													className="series-open"
													onClick={() => onOpenExperiment(row.experiment.id)}
													aria-label={`Open ${row.experiment.title}`}
												>
													Open <ArrowUpRight size={13} />
												</button>
											</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
						<p className="series-note">
							Computed from the {totalSamples} samples logged in Re:Gap. Each
							experiment's success metric holds the figures for its full
							evaluation set.
						</p>
					</section>
				);
			})}
		</div>
	);
}
