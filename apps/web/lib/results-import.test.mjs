import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
	groupRuns,
	parseCsv,
	RESULTS_CSV_TEMPLATE,
	resultsFromCsv,
	resultsFromFile,
	runTitle,
} from "./results-import.ts";

test("CSV parser handles quotes, commas and CRLF", () => {
	assert.deepEqual(parseCsv('a,b\r\n"x, y","say ""hi"""\r\n'), [
		["a", "b"],
		["x, y", 'say "hi"'],
	]);
});

test("the CSV template imports as valid results", () => {
	const results = resultsFromCsv(
		RESULTS_CSV_TEMPLATE,
		"2026-12-04T00:00:00.000Z",
	);
	assert.equal(results.length, 2);
	assert.equal(results[0].epsilon, 8 / 255);
	assert.equal(results[0].perturbed.predictedLabel, "dog");
	assert.deepEqual(results[0].similarity, { metric: "SSIM", value: 0.83 });
	// Stable IDs make a second import a no-op.
	assert.equal(results[0].id, resultsFromCsv(RESULTS_CSV_TEMPLATE)[0].id);
});

test("CSV aliases and percent confidences are accepted", () => {
	const [result] = resultsFromCsv(
		"Image ID,Label,eps,clean_pred,clean_conf,adv_pred,adv_conf,cam_ssim\n7,cat,0.0314,cat,91%,dog,64,0.5\n",
	);
	assert.equal(result.original.confidence, 0.91);
	assert.equal(result.perturbed.confidence, 0.64);
	assert.equal(result.attack, "FGSM");
	assert.equal(result.similarity.metric, "SSIM");
});

test("missing columns and bad rows give a clear error", () => {
	assert.throws(
		() => resultsFromCsv("sample_id,true_label\n1,cat\n"),
		/missing the columns/,
	);
	assert.throws(
		() =>
			resultsFromCsv(
				"sample_id,original_label,original_confidence,perturbed_label,perturbed_confidence\n1,cat,250,dog,0.4\n",
			),
		/Row 2/,
	);
});

test("the FGSM script's JSON output groups into one run per ε", () => {
	const dir = new URL(
		"../../../experiments/fgsm-gradcam/results/regap/",
		import.meta.url,
	);
	const all = ["1", "8"].flatMap((eps) =>
		resultsFromFile(
			`results-fgsm-eps-${eps}-255.json`,
			readFileSync(new URL(`results-fgsm-eps-${eps}-255.json`, dir), "utf8"),
		),
	);
	const runs = groupRuns(all);
	assert.equal(runs.length, 2);
	assert.equal(runTitle(runs[0]), "FGSM at ε = 1/255");
	assert.equal(runTitle(runs[1]), "FGSM at ε = 8/255");
	assert.ok(
		runs.every((run) => run.results.length > 0 && run.results.length <= 50),
	);
});
