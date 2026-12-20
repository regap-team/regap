import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import "./workspace.css";
import "./observatory.css";
import "./atlas.css";
import "./research.css";
import "./traceability.css";
import "./experiments.css";
import "./pdf-reader.css";
import "./collaboration.css";
import "./coverage.css";
import "./reproducibility.css";
import "./paper-kit.css";
import "./overview.css";
import "./journal.css";

const geistSans = localFont({
	src: "./fonts/GeistVF.woff",
	variable: "--font-geist-sans",
	display: "swap",
});
const geistMono = localFont({
	src: "./fonts/GeistMonoVF.woff",
	variable: "--font-geist-mono",
	display: "swap",
});
// Newsreader (SIL Open Font License) for headings, titles and quotations.
const newsreader = localFont({
	src: [
		{ path: "./fonts/NewsreaderVF.woff2", style: "normal", weight: "200 800" },
		{
			path: "./fonts/NewsreaderItalicVF.woff2",
			style: "italic",
			weight: "200 800",
		},
	],
	variable: "--font-newsreader",
	display: "swap",
});

/**
 * The public URL comes from the environment so the app can move to its own
 * domain without code changes. On Vercel, VERCEL_PROJECT_PRODUCTION_URL is set
 * automatically; NEXT_PUBLIC_SITE_URL overrides it for a custom domain.
 */
function siteUrl(): URL | undefined {
	const configured =
		process.env.NEXT_PUBLIC_SITE_URL ??
		(process.env.VERCEL_PROJECT_PRODUCTION_URL
			? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
			: undefined);
	if (!configured) return undefined;
	try {
		return new URL(configured);
	} catch {
		return undefined;
	}
}

const description =
	"A research workspace for tracing literature, identifying evidence-linked gaps, and planning reproducible experiments.";

// The preview image is app/opengraph-image.png; X falls back to it as well.
export const metadata: Metadata = {
	metadataBase: siteUrl(),
	title: "Re:Gap · Evidence-linked research gaps",
	description,
	openGraph: {
		type: "website",
		siteName: "Re:Gap",
		title: "Re:Gap · Evidence-linked research gaps",
		description,
	},
	twitter: { card: "summary_large_image" },
};

export default function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode;
}>) {
	return (
		<html lang="en">
			<body
				className={`${geistSans.variable} ${geistMono.variable} ${newsreader.variable}`}
			>
				{children}
			</body>
		</html>
	);
}
