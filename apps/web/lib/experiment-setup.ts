/**
 * Reproducibility details for one experiment run: what a reader needs to
 * repeat it (data, model, attack, explainer, seed, code, software and
 * hardware). Stored on the experiment as `setup`, filled by hand or from the
 * `setup` block of an experiment script's metrics.json.
 */

export type SetupFieldId =
	| "dataset"
	| "subset"
	| "subsetHash"
	| "model"
	| "checkpoint"
	| "attack"
	| "epsilon"
	| "explainer"
	| "control"
	| "seed"
	| "code"
	| "command"
	| "software"
	| "hardware";

export type SetupGroup = "Data" | "Model" | "Attack and explainer" | "Run";

export type SetupField = {
	id: SetupFieldId;
	group: SetupGroup;
	label: string;
	/** Counted by the completeness score. */
	required: boolean;
	/** Shown in a monospace font (hashes, commits, commands). */
	mono?: boolean;
	/** Placeholder text in the edit form. */
	example: string;
	maxLength: number;
};

export const SETUP_GROUPS: SetupGroup[] = [
	"Data",
	"Model",
	"Attack and explainer",
	"Run",
];

export const SETUP_FIELDS: readonly SetupField[] = [
	{
		id: "dataset",
		group: "Data",
		label: "Dataset",
		required: true,
		example: "CIFAR-10 test split",
		maxLength: 300,
	},
	{
		id: "subset",
		group: "Data",
		label: "Subset",
		required: true,
		example: "1000 images, 100 per class, seed 0",
		maxLength: 300,
	},
	{
		id: "subsetHash",
		group: "Data",
		label: "Subset hash",
		required: true,
		mono: true,
		example: "sha1:… of the sample indices",
		maxLength: 200,
	},
	{
		id: "model",
		group: "Model",
		label: "Model",
		required: true,
		example: "ResNet-18 (torchvision, CIFAR stem)",
		maxLength: 300,
	},
	{
		id: "checkpoint",
		group: "Model",
		label: "Checkpoint SHA-256",
		required: true,
		mono: true,
		example: "sha256sum of the weights file",
		maxLength: 200,
	},
	{
		id: "attack",
		group: "Attack and explainer",
		label: "Attack",
		required: true,
		example: "FGSM, untargeted, L∞, clipped to [0,1]",
		maxLength: 500,
	},
	{
		id: "epsilon",
		group: "Attack and explainer",
		label: "Budget (ε)",
		required: true,
		example: "8/255",
		maxLength: 200,
	},
	{
		id: "explainer",
		group: "Attack and explainer",
		label: "Explainer",
		required: true,
		example: "Grad-CAM on layer4",
		maxLength: 500,
	},
	{
		id: "control",
		group: "Attack and explainer",
		label: "Control",
		required: false,
		example: "Random ±ε sign noise at the same budget",
		maxLength: 500,
	},
	{
		id: "seed",
		group: "Run",
		label: "Seed",
		required: true,
		mono: true,
		example: "0",
		maxLength: 100,
	},
	{
		id: "code",
		group: "Run",
		label: "Code commit",
		required: true,
		mono: true,
		example: "git rev-parse HEAD",
		maxLength: 200,
	},
	{
		id: "command",
		group: "Run",
		label: "Command",
		required: true,
		mono: true,
		example: "python fgsm_gradcam.py all --epochs 10",
		maxLength: 1000,
	},
	{
		id: "software",
		group: "Run",
		label: "Software",
		required: true,
		example: "Python 3.13, PyTorch 2.15, torchvision 0.29",
		maxLength: 500,
	},
	{
		id: "hardware",
		group: "Run",
		label: "Hardware",
		required: true,
		example: "CPU, 4 cores",
		maxLength: 300,
	},
];

export type ExperimentSetup = Partial<Record<SetupFieldId, string>> & {
	/** Where the values came from, e.g. "metrics.json, generated …". */
	source?: string;
	/** Last change; the newer setup wins when workspaces merge. */
	updatedAt: string;
};

export type SetupCompleteness = {
	recorded: number;
	required: number;
	missing: SetupField[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isTimestamp(value: unknown): value is string {
	return (
		typeof value === "string" &&
		value.length <= 50 &&
		!Number.isNaN(Date.parse(value))
	);
}

/** Validates a stored setup. Unknown keys are ignored, as for other records. */
export function isExperimentSetup(value: unknown): value is ExperimentSetup {
	if (!isRecord(value) || !isTimestamp(value.updatedAt)) return false;
	if (
		value.source !== undefined &&
		!(typeof value.source === "string" && value.source.length <= 300)
	)
		return false;
	return SETUP_FIELDS.every((field) => {
		const text = value[field.id];
		return (
			text === undefined ||
			(typeof text === "string" &&
				text.trim().length > 0 &&
				text.length <= field.maxLength)
		);
	});
}

/** A field label for use inside a sentence: "Code commit" becomes "code commit",
 * while "Checkpoint SHA-256" keeps its acronym. */
export function inlineLabel(label: string): string {
	const second = label.charAt(1);
	if (second && second !== second.toLowerCase()) return label;
	return label.charAt(0).toLowerCase() + label.slice(1);
}

export function setupCompleteness(
	setup: ExperimentSetup | undefined,
): SetupCompleteness {
	const required = SETUP_FIELDS.filter((field) => field.required);
	const missing = required.filter((field) => !setup?.[field.id]?.trim());
	return {
		recorded: required.length - missing.length,
		required: required.length,
		missing,
	};
}

/** The setup saved last, so a merge never replaces newer details with older ones. */
export function newerSetup(
	current: ExperimentSetup | undefined,
	incoming: ExperimentSetup | undefined,
): ExperimentSetup | undefined {
	if (!current) return incoming;
	if (!incoming) return current;
	return Date.parse(incoming.updatedAt) > Date.parse(current.updatedAt)
		? incoming
		: current;
}

/**
 * Build a setup from form values: values are trimmed, empty fields are left
 * out and over-long ones are cut to the field's limit.
 */
export function setupFromForm(
	values: Partial<Record<SetupFieldId, string>>,
	options: { source?: string; now?: string } = {},
): ExperimentSetup {
	const setup: ExperimentSetup = {
		updatedAt: options.now ?? new Date().toISOString(),
	};
	for (const field of SETUP_FIELDS) {
		const text = values[field.id]?.trim();
		if (text) setup[field.id] = text.slice(0, field.maxLength);
	}
	const source = options.source?.trim();
	if (source) setup.source = source.slice(0, 300);
	return setup;
}

/** The fields that differ between two setups, by label. */
export function changedSetupFields(
	before: ExperimentSetup | undefined,
	after: ExperimentSetup | undefined,
): string[] {
	return SETUP_FIELDS.filter(
		(field) => (before?.[field.id] ?? "") !== (after?.[field.id] ?? ""),
	).map((field) => field.label);
}

// ---------------------------------------------------------------------------
// metrics.json import

type Text = string | undefined;

function asText(value: unknown): Text {
	if (typeof value === "string") return value.trim() || undefined;
	if (typeof value === "number" && Number.isFinite(value)) return String(value);
	return undefined;
}

function pick(source: Record<string, unknown>, keys: string[]): Text {
	for (const key of keys) {
		const text = asText(source[key]);
		if (text) return text;
	}
	return undefined;
}

function hardwareLabel(device: Text): Text {
	if (!device) return undefined;
	const name = device.toLowerCase();
	if (name === "cpu") return "CPU";
	if (name === "mps") return "Apple GPU (MPS)";
	if (name === "cuda" || /^cuda:\d+$/.test(name)) return `GPU (${device})`;
	return device;
}

function epsilonText(value: unknown): Text {
	if (typeof value === "number" && Number.isFinite(value) && value > 0) {
		const scaled = value * 255;
		return Math.abs(scaled - Math.round(scaled)) < 1e-3
			? `${Math.round(scaled)}/255`
			: String(value);
	}
	return asText(value);
}

const SOFTWARE_KEYS: Array<[string, string]> = [
	["python", "Python"],
	["torch", "PyTorch"],
	["pytorch", "PyTorch"],
	["torchvision", "torchvision"],
	["tensorflow", "TensorFlow"],
	["jax", "JAX"],
	["numpy", "NumPy"],
	["cuda", "CUDA"],
];

export type MetricsSetupImport = {
	setup: ExperimentSetup;
	/** The fields this file filled. */
	filled: SetupFieldId[];
};

/**
 * Read the `setup` block of an experiment script's metrics.json (as written by
 * experiments/fgsm-gradcam/fgsm_gradcam.py), or a bare setup object. Values
 * from the file replace those already recorded; fields the file lacks keep
 * their recorded values. Pass `epsilon` (for example "8/255", from the
 * experiment's logged results) when the file covers several budgets.
 */
export function setupFromMetrics(
	input: unknown,
	options: {
		existing?: ExperimentSetup;
		epsilon?: string;
		fileName?: string;
		now?: string;
	} = {},
): MetricsSetupImport {
	if (!isRecord(input))
		throw new Error("This file is not a JSON object with a run setup.");
	const block = isRecord(input.setup) ? input.setup : input;
	const found: Partial<Record<SetupFieldId, Text>> = {
		dataset: pick(block, ["dataset", "data"]),
		subset: pick(block, ["subset", "split", "samples"]),
		model: pick(block, ["model", "architecture", "network"]),
		attack: pick(block, ["attack"]),
		explainer: pick(block, [
			"xai",
			"explainer",
			"explanation",
			"interpreter",
			"saliency",
		]),
		control: pick(block, ["control"]),
		seed: pick(block, ["seed", "random_seed"]),
		code: pick(block, ["code_commit", "git_commit", "commit", "code"]),
		command: pick(block, ["command", "cmd", "argv"]),
		hardware:
			pick(block, ["hardware", "gpu", "cpu"]) ??
			hardwareLabel(pick(block, ["device"])),
	};

	const sha1 = pick(block, ["subset_indices_sha1", "subset_sha1"]);
	const sha256 = pick(block, ["subset_indices_sha256", "subset_sha256"]);
	found.subsetHash = sha256
		? `sha256:${sha256}`
		: sha1
			? `sha1:${sha1}`
			: pick(block, ["subset_hash", "indices_hash"]);
	found.checkpoint = pick(block, [
		"checkpoint_sha256",
		"weights_sha256",
		"model_sha256",
		"checkpoint_hash",
	]);
	found.epsilon = epsilonText(block.epsilon ?? block.eps);

	const software = pick(block, ["software", "environment"]);
	const versions: string[] = [];
	const seen = new Set<string>();
	for (const [key, label] of SOFTWARE_KEYS) {
		const version = asText(block[key]);
		if (!version || seen.has(label)) continue;
		seen.add(label);
		versions.push(`${label} ${version}`);
	}
	found.software =
		software ?? (versions.length ? versions.join(", ") : undefined);

	const filled = SETUP_FIELDS.map((field) => field.id).filter((id) =>
		Boolean(found[id]?.trim()),
	);
	if (filled.length === 0)
		throw new Error(
			'This file has no run setup. Use a metrics.json with a "setup" block, like the one fgsm_gradcam.py writes.',
		);
	// A file that covers several budgets leaves ε to the experiment's results.
	found.epsilon ||= options.epsilon?.trim() || undefined;

	const generated = asText(input.generated_at ?? input.generatedAt);
	const generatedOn =
		generated && !Number.isNaN(Date.parse(generated))
			? new Date(generated).toISOString().slice(0, 16).replace("T", " ")
			: undefined;
	const name = options.fileName?.trim() || "metrics.json";
	const values: Partial<Record<SetupFieldId, string>> = {};
	for (const field of SETUP_FIELDS)
		values[field.id] = found[field.id] || options.existing?.[field.id];
	return {
		setup: setupFromForm(values, {
			source: generatedOn ? `${name}, generated ${generatedOn} UTC` : name,
			now: options.now,
		}),
		filled,
	};
}
