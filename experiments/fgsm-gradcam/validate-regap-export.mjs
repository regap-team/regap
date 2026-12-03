// Checks the exported files against ReGap's own import validators.
// Usage: node --experimental-strip-types experiments/fgsm-gradcam/validate-regap-export.mjs [results/regap]
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
	isExperimentResult,
	MAX_RESULTS_PER_EXPERIMENT,
	parseWorkspaceExport,
	summarizeResults,
} from "../../apps/web/lib/research-data.ts";

const dir =
	process.argv[2] ?? new URL("./results/regap", import.meta.url).pathname;
for (const name of readdirSync(dir)
	.filter((file) => file.endsWith(".json"))
	.sort()) {
	const data = JSON.parse(readFileSync(join(dir, name), "utf8"));
	if (Array.isArray(data)) {
		assert.ok(
			data.length <= MAX_RESULTS_PER_EXPERIMENT,
			`${name}: too many results`,
		);
		for (const [i, result] of data.entries())
			assert.ok(isExperimentResult(result), `${name}[${i}] invalid`);
		const s = summarizeResults(data);
		console.log(
			`${name}: ${data.length} valid results, flip rate ${(s.flipRate * 100).toFixed(1)}%, mean ${s.similarityMetric} ${s.meanSimilarity?.toFixed(3)}`,
		);
	} else {
		const workspace = parseWorkspaceExport(data);
		console.log(
			`${name}: valid v${workspace.version} workspace, ${workspace.experiments.length} experiments`,
		);
	}
}
