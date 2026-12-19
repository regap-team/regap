/** The workspace's pages, in sidebar order. Each has its own address. */
export const viewIds = [
	"overview",
	"library",
	"coverage",
	"gaps",
	"experiments",
	"trace",
] as const;

export type View = (typeof viewIds)[number];

/** "#experiments" → "experiments"; anything else is the overview. */
export function viewFromHash(hash: string): View {
	const id = hash.replace(/^#\/?/, "");
	return viewIds.find((view) => view === id) ?? "overview";
}

/** The address fragment of a page: "#library", or "" for the overview. */
export function hashForView(view: View): string {
	return view === "overview" ? "" : `#${view}`;
}
