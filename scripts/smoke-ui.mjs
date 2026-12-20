import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire("/tmp/regap-playwright/smoke-test.cjs");
const { chromium } = require("playwright");
const browser = await chromium.launch({
	headless: true,
	args: ["--no-sandbox"],
});

// Next.js 16 blocks dev resources (HMR, hydration) for 127.0.0.1 unless allow-listed.
const baseURL = "http://localhost:3000";
const screenshotDir = "artifacts/observatory";

async function clickNav(page, name) {
	await page
		.getByRole("navigation", { name: "Main navigation" })
		.getByRole("button", { name })
		.click();
}

async function run() {
	await mkdir(screenshotDir, { recursive: true });
	const context = await browser.newContext({
		viewport: { width: 1440, height: 900 },
		acceptDownloads: true,
	});
	const page = await context.newPage();
	const errors = [];

	page.on("pageerror", (error) => errors.push(error.message));
	for (let attempt = 0; attempt < 30; attempt++) {
		try {
			await page.goto(baseURL, {
				waitUntil: "domcontentloaded",
				timeout: 5000,
			});
			break;
		} catch (error) {
			if (attempt === 29) throw error;
			await new Promise((resolve) => setTimeout(resolve, 1000));
		}
	}

	// A fresh workspace opens on the welcome screen with the case study one
	// click away. The illustrative samples are hidden: no records are shown.
	await page
		.getByRole("heading", { name: /Find a research gap you can defend/ })
		.waitFor();
	assert.equal(
		await page.getByRole("button", { name: "Open the case study" }).count(),
		1,
	);
	assert.equal(await page.locator(".graph-node.atlas-node").count(), 0);
	// Samples can be shown again on demand; the research map then renders them.
	await page.getByRole("button", { name: "Show sample data" }).click();
	assert.equal(await page.locator(".atlas-workspace").count(), 1);
	assert.equal(
		(await page.locator(".graph-node.atlas-node").count()) >= 5,
		true,
	);
	assert.equal(await page.locator(".regap-app.regap-light").count(), 1);
	await page.screenshot({
		path: `${screenshotDir}/01-desktop-daylight.png`,
		fullPage: true,
		animations: "disabled",
	});

	const graph = page.getByRole("region", { name: "Research knowledge graph" });
	await graph.getByRole("button", { name: "2D", exact: true }).click();
	assert.equal(
		await graph
			.getByRole("button", { name: "2D", exact: true })
			.getAttribute("aria-pressed"),
		"true",
	);
	await graph.getByRole("button", { name: "3D", exact: true }).click();
	await graph.getByRole("button", { name: "List", exact: true }).click();
	await graph.locator(".atlas-data-list > button").nth(4).waitFor();
	assert.equal(
		(await graph.locator(".atlas-data-list > button").count()) >= 5,
		true,
	);
	await graph.getByRole("button", { name: "Connections", exact: true }).click();
	await graph.locator(".atlas-data-list > button").first().waitFor();
	assert.equal(
		(await graph.locator(".atlas-data-list > button").count()) >= 1,
		true,
	);
	await graph.getByRole("button", { name: "Map", exact: true }).click();
	await graph.getByRole("button", { name: "Zoom in" }).click();
	await graph.getByRole("button", { name: "Reset graph orientation" }).click();
	await graph.getByRole("checkbox", { name: "Papers" }).uncheck();
	await graph
		.locator(".atlas-node--paper")
		.first()
		.waitFor({ state: "detached" });
	assert.equal(await graph.locator(".atlas-node--paper").count(), 0);
	await graph.getByRole("checkbox", { name: "Papers" }).check();
	await graph.locator(".atlas-node--paper").first().waitFor();
	assert.equal((await graph.locator(".atlas-node--paper").count()) > 0, true);

	await page.getByRole("button", { name: "Switch to dark theme" }).click();
	assert.equal(await page.locator(".regap-app.regap-light").count(), 0);
	await page.screenshot({
		path: `${screenshotDir}/02-desktop-night.png`,
		fullPage: true,
		animations: "disabled",
	});
	await page.reload();
	assert.equal(await page.locator(".regap-app.regap-light").count(), 0);
	await page.getByRole("button", { name: "Switch to light theme" }).click();
	assert.equal(await page.locator(".regap-app.regap-light").count(), 1);
	assert.equal((await page.locator(".graph-node").count()) > 0, true);

	// A researcher can add a paper with primary-source metadata.
	await clickNav(page, "Paper library");
	await page.getByRole("button", { name: "Add a paper" }).click();
	const paperDialog = page.getByRole("dialog", {
		name: "Add a research paper",
	});
	await paperDialog.getByLabel("Paper title").fill("Smoke-tested GPU paper");
	await paperDialog.getByLabel("Authors").fill("Browser Test");
	await paperDialog
		.getByLabel("Abstract or notes")
		.fill("Functional source record.");
	await paperDialog
		.getByLabel("Source URL (optional)")
		.fill("https://example.org/paper");
	await paperDialog.getByRole("button", { name: "Add to library" }).click();
	assert.equal(
		(await page.getByText("Smoke-tested GPU paper").count()) > 0,
		true,
	);
	// Quotes are explicit user evidence, never inferred from metadata.
	await page.getByRole("button", { name: "Add source evidence" }).click();
	await page
		.getByLabel("Exact source quote")
		.fill("Browser-test fixture passage, not scientific evidence.");
	await page.getByLabel("Page or section location").fill("Fixture page 1");
	await page
		.getByLabel("Your interpretation")
		.fill("Synthetic evidence used only to verify the application workflow.");
	await page
		.getByLabel("I checked this quote and location against the original source")
		.check();
	await page
		.getByRole("button", { name: "Save evidence", exact: true })
		.click();

	// Related papers: Crossref can count citing papers but cannot list them, so
	// the dialog says so instead of opening an empty tab.
	await page.route("**/api/papers/related?*", (route) =>
		route.fulfill({
			json: {
				provider: "Crossref",
				references: [],
				citedBy: [],
				similar: [],
				referenceCount: 0,
				citedByCount: 13,
			},
		}),
	);
	await page.getByRole("button", { name: "Find related papers" }).click();
	const relatedDialog = page.getByRole("dialog", { name: "Related papers" });
	await relatedDialog
		.getByText("Crossref knows of 13 citing papers, but returned no list.")
		.waitFor();
	assert.equal(await relatedDialog.getByRole("tab").count(), 0);
	await relatedDialog
		.getByRole("button", { name: "Done", exact: true })
		.click();

	// Stub the provider boundary so CI does not depend on external rate limits.
	await page.route("**/api/papers?*", (route) =>
		route.fulfill({
			json: {
				papers: [
					{
						id: "imported-crossref-browser-fixture",
						title: "Scholarly import browser fixture",
						authors: "Browser Test",
						year: 2024,
						venue: "Test fixture",
						summary: "Fixture abstract",
						limitation: "Not yet assessed.",
						url: "https://example.org/fixture",
						provenance: {
							provider: "Crossref",
							sourceId: "https://doi.org/10.1000/browser-fixture",
							retrievedAt: "2026-12-03T00:00:00.000Z",
						},
					},
				],
			},
		}),
	);
	await page
		.getByRole("combobox", { name: "Search current section" })
		.fill("fixture research topic");
	await page
		.getByRole("combobox", { name: "Search current section" })
		.press("Enter");
	const scholarlyDialog = page.getByRole("dialog", {
		name: "Find scholarly papers",
	});
	await scholarlyDialog
		.getByRole("button", { name: "Import paper", exact: true })
		.click();
	assert.equal(
		await scholarlyDialog
			.getByRole("button", { name: "Already in library" })
			.isDisabled(),
		true,
	);
	await scholarlyDialog
		.getByRole("button", { name: "Done", exact: true })
		.click();

	// A candidate gap must be explicitly grounded in one or more papers.
	await clickNav(page, "Gap explorer");
	await page.getByRole("button", { name: "New research gap" }).click();
	const gapDialog = page.getByRole("dialog", { name: "New research gap" });
	await gapDialog
		.getByLabel("Research question / gap title")
		.fill("Smoke-tested research question");
	await gapDialog
		.getByLabel("Why might this be unanswered?")
		.fill("Paper suggests a limitation.");
	await gapDialog
		.getByLabel("What would you check next?")
		.fill("Read contradictory work.");
	await gapDialog
		.getByRole("checkbox", { name: /Smoke-tested GPU paper/ })
		.check();
	await gapDialog.getByRole("checkbox", { name: /Fixture page 1/ }).check();
	await gapDialog.getByRole("button", { name: "Create candidate gap" }).click();
	assert.equal(
		(await page.getByText("Smoke-tested research question").count()) > 0,
		true,
	);
	await page
		.getByLabel("Related-work search query")
		.fill("fixture counter-evidence search");
	await page
		.getByLabel("Reasoning and remaining uncertainty")
		.fill("Synthetic review fixture; no scientific novelty claim.");
	await page.getByRole("button", { name: "Save review decision" }).click();
	await page
		.locator(".regap-inspector")
		.getByText("Retained for investigation", { exact: true })
		.first()
		.waitFor();

	// The paper kit turns the gap into a LaTeX project: a stored zip, so the
	// quote and the \cite appear verbatim in its bytes. "Open in Overleaf"
	// posts the same zip as a data URL (intercepted here, nothing is sent).
	const kit = page.getByRole("region", { name: "Paper kit (LaTeX)" });
	await kit.getByText("1 paper · 1 quote · 0 experiments").waitFor();
	const kitDownload = page.waitForEvent("download");
	await kit.getByRole("button", { name: "Download .zip" }).click();
	const kitFile = await (await kitDownload).path();
	const kitBytes = await readFile(kitFile);
	assert.equal(kitBytes.subarray(0, 4).toString("hex"), "504b0304");
	const kitText = kitBytes.toString("utf8");
	assert.match(kitText, /\\input\{sections\/related-work\}/);
	assert.match(
		kitText,
		/``Browser-test fixture passage, not scientific evidence\.''~\\cite\{test\d{4}smoketested\}/,
	);
	assert.match(kitText, /@article\{test\d{4}smoketested,/);
	let overleafPost = "";
	await context.route("https://www.overleaf.com/docs", async (route) => {
		overleafPost = route.request().postData() ?? "";
		await route.fulfill({ contentType: "text/html", body: "<p>stub</p>" });
	});
	const overleafTab = context.waitForEvent("page");
	await kit.getByRole("button", { name: "Open in Overleaf" }).click();
	await (await overleafTab).close();
	const overleafFields = new URLSearchParams(overleafPost);
	assert.equal(overleafFields.get("engine"), "pdflatex");
	assert.equal(overleafFields.get("main_document"), "main.tex");
	assert.match(
		overleafFields.get("snip_uri") ?? "",
		/^data:application\/zip;base64,UEsDB/,
	);
	await context.unroute("https://www.overleaf.com/docs");
	await page.getByRole("button", { name: "Close source inspector" }).click();
	await page
		.getByRole("button", { name: "Shortlist", exact: true })
		.first()
		.click();

	// The shortcut must actually show only shortlisted candidates.
	await page.getByRole("button", { name: /Shortlisted gaps/ }).click();
	assert.equal(
		await page
			.getByRole("button", { name: /All candidates/ })
			.getAttribute("aria-pressed"),
		"false",
	);
	assert.equal(
		(await page.getByText("Smoke-tested research question").count()) > 0,
		true,
	);

	const candidate = page
		.locator(".gap-card")
		.filter({ hasText: "Smoke-tested research question" });
	await candidate.getByRole("button", { name: /Plan a test/ }).click();
	const planDialog = page.getByRole("dialog", { name: "Plan an experiment" });
	await planDialog
		.getByLabel("Experiment title")
		.fill("Smoke-tested experiment");
	await planDialog.getByLabel("Hypothesis").fill("P95 latency should improve.");
	await planDialog.getByLabel("Baseline").fill("Static scheduler");
	await planDialog.getByLabel("Evaluation metric").fill("P95 latency");
	await planDialog
		.getByRole("button", { name: "Save experiment plan" })
		.click();
	assert.equal(
		await page
			.getByRole("heading", { name: "Smoke-tested experiment" })
			.count(),
		1,
	);

	// Saved data persists and is portable between browser sessions.
	await page.reload();
	await clickNav(page, "Experiments");
	assert.equal(
		await page
			.getByRole("heading", { name: "Smoke-tested experiment" })
			.count(),
		1,
	);
	// Record an original vs. perturbed result and compare it side by side.
	const plan = page
		.locator(".experiment-card")
		.filter({ hasText: "Smoke-tested experiment" });
	await plan.getByRole("button", { name: "Record result" }).click();
	const resultDialog = page.getByRole("dialog", {
		name: "Record experiment result",
	});
	await resultDialog.getByLabel("Sample ID").fill("CIFAR-10 test #1042");
	await resultDialog.getByLabel("True label").fill("cat");
	const heatmap = {
		name: "gradcam.png",
		mimeType: "image/png",
		buffer: Buffer.from(
			"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
			"base64",
		),
	};
	for (const [name, label, confidence] of [
		["Original input", "cat", "92.4"],
		["Perturbed input", "dog", "71"],
	]) {
		const group = resultDialog.getByRole("group", { name });
		await group.getByLabel("Predicted label").fill(label);
		await group.getByLabel("Confidence (%)").fill(confidence);
		await group.getByLabel(/Grad-CAM heatmap/).setInputFiles(heatmap);
		await group.getByRole("img").waitFor();
	}
	await resultDialog
		.getByLabel("Heatmap similarity metric (optional)")
		.fill("SSIM");
	await resultDialog.getByLabel("Similarity value").fill("0.84");
	await resultDialog.getByRole("button", { name: "Save result" }).click();
	await plan.getByText("Prediction changed: cat → dog").waitFor();
	assert.equal(await plan.locator(".result-heatmap img").count(), 2);
	assert.equal(await plan.getByText("(b) FGSM, ε = 8/255").count(), 1);
	await plan.screenshot({
		path: `${screenshotDir}/05-experiment-comparison.png`,
		animations: "disabled",
	});

	const downloadPromise = page.waitForEvent("download");
	await page.getByRole("button", { name: "Export workspace" }).click();
	const download = await downloadPromise;
	const destination = "/tmp/regap-workspace-smoke.json";
	await download.saveAs(destination);
	const exportData = JSON.parse(await readFile(destination, "utf8"));
	assert.equal(exportData.version, 3);
	assert.equal(exportData.customPapers.length, 2);
	assert.equal(
		exportData.customPapers.reduce(
			(n, paper) => n + (paper.evidence?.length ?? 0),
			0,
		),
		1,
	);
	assert.equal(exportData.customGaps.length, 1);
	assert.equal(exportData.customGaps[0].evidenceIds.length, 1);
	assert.equal(exportData.customGaps[0].reviews.length, 1);
	assert.equal(exportData.experiments.length, 1);
	assert.equal(exportData.experiments[0].results.length, 1);
	assert.match(
		exportData.experiments[0].results[0].perturbed.heatmap,
		/^data:image\//,
	);

	// Browser-side JSON import must restore all linked records.
	page.once("dialog", (dialog) => dialog.accept());
	await page
		.getByRole("button", { name: "Delete Smoke-tested experiment" })
		.click();
	await page
		.locator('input[aria-label="Select Re:Gap backup JSON"]')
		.setInputFiles(destination);
	// A non-empty workspace asks whether to merge or replace; merging restores
	// the deleted experiment without touching anything else.
	await page
		.getByRole("dialog", { name: "How should this backup be added?" })
		.getByRole("button", { name: /Merge into my workspace/ })
		.click();
	await page.getByText(/Merged 1 new experiment, 1 result\./).waitFor();
	await clickNav(page, "Experiments");
	assert.equal(
		await page
			.getByRole("heading", { name: "Smoke-tested experiment" })
			.count(),
		1,
	);
	assert.equal(
		await page.getByText("Prediction changed: cat → dog").count(),
		1,
	);

	// Results exported by an experiment script append without replacing the workspace.
	const resultsFile = "/tmp/regap-results-import.json";
	const scripted = {
		...exportData.experiments[0].results[0],
		id: "result-scripted-1",
		sampleId: "CIFAR-10 test #7",
	};
	await writeFile(
		resultsFile,
		JSON.stringify([scripted, exportData.experiments[0].results[0]]),
	);
	await page.getByLabel("Results file to import").setInputFiles(resultsFile);
	await page
		.getByText(/Imported 1 result from .* \(1 already recorded\)/)
		.waitFor();
	assert.equal(
		await page
			.getByRole("button", { name: "CIFAR-10 test #7", exact: true })
			.count(),
		1,
	);

	// The reproducibility card fills from the setup block of an experiment
	// script's metrics.json (ε comes from the logged results), names what is
	// missing, and copies a LaTeX table for a paper's appendix.
	const setupCard = page
		.locator(".experiment-card")
		.filter({ hasText: "Smoke-tested experiment" })
		.locator(".setup-panel");
	await setupCard
		.getByLabel("metrics.json to fill the run setup from")
		.setInputFiles("experiments/fgsm-gradcam/results/metrics.json");
	await setupCard
		.getByText(
			"Filled 11 items from metrics.json. Still missing: code commit, command.",
		)
		.waitFor();
	assert.equal(await setupCard.getByText("8/255", { exact: true }).count(), 1);
	await setupCard.getByRole("button", { name: "Edit setup" }).click();
	await setupCard.getByLabel("Code commit").fill("895e5b2");
	await setupCard
		.getByLabel("Command")
		.fill("python fgsm_gradcam.py all --epochs 10 --per-class 100");
	await setupCard.getByRole("button", { name: "Save setup" }).click();
	await setupCard.getByText("Complete").waitFor();
	await page.evaluate(() => {
		window.__copied = [];
		navigator.clipboard.writeText = async (text) => {
			window.__copied.push(text);
		};
	});
	await setupCard.getByRole("button", { name: "LaTeX" }).click();
	await setupCard.getByText(/Copied the LaTeX table/).waitFor();
	const [latex] = await page.evaluate(() => window.__copied);
	assert.match(
		latex,
		/Code commit & \\raggedright \\texttt\{895e5b2\}\\tabularnewline/,
	);
	assert.match(latex, /Budget \(\$\\varepsilon\$\) & \\raggedright 8\/255/);
	assert.match(latex, /13 of 13 required items recorded\./);

	// The coverage matrix tags experiments (and saved method passages) with
	// the attacks, metrics and other terms they name, including the
	// researcher's own terms, and exports the matrix as a LaTeX table.
	await clickNav(page, "Coverage matrix");
	await page
		.getByRole("combobox", { name: "Term type" })
		.selectOption("metric");
	await page.getByRole("textbox", { name: "Term name" }).fill("P95 latency");
	await page.getByRole("button", { name: "Add term" }).click();
	await page
		.getByRole("button", { name: /^Attack FGSM with metric P95 latency/ })
		.click();
	await page
		.getByRole("complementary", { name: "Cell details" })
		.getByRole("button", { name: "Smoke-tested experiment" })
		.waitFor();
	const texPromise = page.waitForEvent("download");
	await page.getByRole("button", { name: "LaTeX", exact: true }).click();
	const tex = await readFile(await (await texPromise).path(), "utf8");
	assert.match(tex, /\\begin\{tabular\}/);
	assert.match(tex, /FGSM & \$\\star\$ \\\\/);
	await page.screenshot({
		path: `${screenshotDir}/06-coverage-matrix.png`,
		fullPage: true,
		animations: "disabled",
	});
	assert.deepEqual(errors, []);

	// The case study opens in one click on a fresh workspace, the overview
	// leads with its research question and finding, and every page has an
	// address that survives a reload.
	const study = await browser.newContext({
		viewport: { width: 1440, height: 900 },
	});
	const studyPage = await study.newPage();
	studyPage.on("pageerror", (error) => errors.push(error.message));
	await studyPage.goto(baseURL, { waitUntil: "domcontentloaded" });
	await studyPage.getByRole("button", { name: "Open the case study" }).click();
	await studyPage
		.getByRole("heading", {
			name: "Do Grad-CAM explanations stay plausible under FGSM attacks on 32×32 images?",
		})
		.waitFor();
	await studyPage.getByRole("heading", { name: "Key finding" }).waitFor();
	await studyPage.screenshot({
		path: `${screenshotDir}/07-case-study-overview.png`,
		fullPage: true,
		animations: "disabled",
	});
	await clickNav(studyPage, "Experiments");
	assert.equal(new URL(studyPage.url()).hash, "#experiments");
	await studyPage.reload();
	await studyPage
		.getByRole("heading", { name: "Experiments", level: 1 })
		.waitFor();
	// Results that carry the input itself show it beside its heatmap.
	await studyPage.locator(".result-tile img").first().waitFor();
	assert.equal(
		await studyPage
			.locator(".result-stage")
			.first()
			.getByText("Input", { exact: true })
			.count(),
		2,
	);
	await studyPage.goBack();
	await studyPage.getByRole("heading", { name: "Key finding" }).waitFor();
	await clickNav(studyPage, "Traceability");
	await studyPage
		.getByRole("group", { name: /Map of papers, evidence, gaps/ })
		.waitFor();
	await studyPage.screenshot({
		path: `${screenshotDir}/08-case-study-trace.png`,
		animations: "disabled",
	});
	await study.close();
	assert.deepEqual(errors, []);

	const mobile = await browser.newContext({
		viewport: { width: 390, height: 844 },
	});
	const mobilePage = await mobile.newPage();
	mobilePage.on("pageerror", (error) => errors.push(error.message));
	await mobilePage.goto(baseURL, { waitUntil: "domcontentloaded" });
	await mobilePage.screenshot({
		path: `${screenshotDir}/03-mobile-daylight.png`,
		fullPage: true,
		animations: "disabled",
	});
	// The appearance control must remain available on narrow screens.
	const mobileThemeToggle = mobilePage.getByRole("button", {
		name: "Switch to dark theme",
	});
	assert.equal(await mobileThemeToggle.isVisible(), true);
	await mobileThemeToggle.click();
	assert.equal(await mobilePage.locator(".regap-app.regap-light").count(), 0);
	await mobilePage.screenshot({
		path: `${screenshotDir}/04-mobile-night.png`,
		fullPage: true,
		animations: "disabled",
	});
	await mobilePage.getByRole("button", { name: "Open navigation" }).click();
	assert.equal(
		await mobilePage.getByRole("button", { name: "Gap explorer" }).isVisible(),
		true,
	);
	await mobilePage.getByRole("button", { name: "Gap explorer" }).click();
	assert.equal(
		await mobilePage.evaluate(
			() => document.documentElement.scrollWidth <= window.innerWidth + 2,
		),
		true,
	);
	await mobilePage.getByRole("button", { name: "Open navigation" }).click();
	await mobilePage.getByRole("button", { name: "Coverage matrix" }).click();
	await mobilePage
		.getByRole("heading", { name: "No coverage to map yet" })
		.waitFor();
	assert.equal(
		await mobilePage.evaluate(
			() => document.documentElement.scrollWidth <= window.innerWidth + 2,
		),
		true,
	);
	assert.deepEqual(errors, []);
	await mobile.close();
	await context.close();
	console.log(
		"Re:Gap browser smoke test passed (desktop, mobile, records, gaps, experiments, coverage, persistence, case study).",
	);
}

try {
	await run();
} finally {
	await browser.close();
}
