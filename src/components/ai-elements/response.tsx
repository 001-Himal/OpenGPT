"use client";

import ReactMarkdown, { type Components } from "react-markdown";
import rehypeKatex from "rehype-katex";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";

import { BentoBlock } from "@/components/ui-blocks/bento-block";
import { ChartBlock } from "@/components/ui-blocks/chart-block";
import { CodeBlock } from "@/components/ui-blocks/code-block";
import { ImageGalleryBlock, type WebImageItem } from "@/components/ui-blocks/image-gallery-block";
import { InteractiveBlock } from "@/components/ui-blocks/interactive-block";
import { MapBlock, type MapLocation } from "@/components/ui-blocks/map-block";
import { MermaidBlock } from "@/components/ui-blocks/mermaid-block";
import {
	OpenUIBlock,
	parseOpenUIMeta,
	type OpenUISizeHint,
} from "@/components/ui-blocks/openui-block";
import {
	computeBalancedBentoSpans,
	spanToColClass,
	type BentoSpanHint,
} from "@/lib/bento-layout";
import { cn } from "@/lib/utils";
import { useSettingsStore } from "@/stores/settings-store";

function CodeOverride({
	className,
	children,
	...props
}: React.ComponentProps<"code">) {
	const match = /language-([\w-]+)/.exec(className ?? "");
	const lang = (match?.[1] ?? "").toLowerCase();
	const text = String(children ?? "").replace(/\n$/, "");
	const isBlock = Boolean(match) || text.includes("\n");

	if (isBlock && (lang === "bento" || lang === "grid")) {
		try {
			const parsed = JSON.parse(text) as unknown;
			return <BentoBlock data={parsed} />;
		} catch {
			// fall through to code block
		}
	}

	if (isBlock && lang === "chart") {
		try {
			const parsed = JSON.parse(text) as {
				chartType?: "bar" | "line" | "pie";
				data?: unknown;
				options?: Record<string, unknown>;
			};
			return (
				<ChartBlock
					chartType={parsed.chartType ?? "bar"}
					data={parsed.data ?? []}
					options={parsed.options}
				/>
			);
		} catch {
			// fall through to code block
		}
	}

	if (isBlock && lang === "quiz") {
		try {
			const parsed = JSON.parse(text) as Record<string, unknown>;
			return <InteractiveBlock component="quiz" props={parsed} />;
		} catch {
			// fall through to code block
		}
	}

	if (isBlock && lang === "checklist") {
		try {
			const parsed = JSON.parse(text) as Record<string, unknown>;
			return <InteractiveBlock component="checklist" props={parsed} />;
		} catch {
			// fall through to code block
		}
	}

	if (isBlock && (lang === "openui" || lang === "openui-lang" || lang === "openuI")) {
		return <OpenUIBlock lang={text} />;
	}
	if (isBlock && lang === "mermaid") {
		return <MermaidBlock syntax={text} />;
	}
	if (isBlock && (lang === "images" || lang === "image_gallery")) {
		try {
			const parsed = JSON.parse(text) as { title?: string; images?: WebImageItem[] };
			if (Array.isArray(parsed.images)) {
				return <ImageGalleryBlock title={parsed.title} images={parsed.images} />;
			}
		} catch {
			// fall through
		}
	}
	if (isBlock && lang === "map") {
		try {
			const parsed = JSON.parse(text) as { title?: string; route?: boolean; locations?: MapLocation[] };
			if (Array.isArray(parsed.locations)) {
				return <MapBlock title={parsed.title} route={parsed.route} locations={parsed.locations} />;
			}
		} catch {
			// fall through
		}
	}

	if (isBlock) {
		return <CodeBlock language={match?.[1] ?? ""} code={text} />;
	}
	return (
		<code
			className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[0.85em]"
			{...props}
		>
			{children}
		</code>
	);
}

function ImgOverride(props: React.ComponentProps<"img">) {
	const { alt, ...rest } = props;
	return (
		// eslint-disable-next-line @next/next/no-img-element
		<img alt={alt ?? ""} className="max-w-full rounded-xl" {...rest} />
	);
}

const components: Components = {
	code: CodeOverride,
	pre: ({ children }) => <>{children}</>,
	table: ({ children }) => (
		<div
			data-testid="table-scroll"
			className="my-3 max-w-full overflow-x-hidden rounded-xl border border-border/70"
		>
			<table className="w-full table-auto border-collapse text-sm [overflow-wrap:anywhere]">
				{children}
			</table>
		</div>
	),
	th: ({ children, ...props }) => (
		<th
			className="border-b border-border/80 bg-muted/40 px-3 py-2 text-left text-xs font-semibold whitespace-normal break-words text-muted-foreground"
			{...props}
		>
			{children}
		</th>
	),
	td: ({ children, ...props }) => (
		<td
			className="border-b border-border/50 px-3 py-2 align-top whitespace-normal break-words"
			{...props}
		>
			{children}
		</td>
	),
	a: ({ children, ...props }) => (
		<a
			target="_blank"
			rel="noopener noreferrer"
			className="text-foreground underline decoration-muted-foreground/50 underline-offset-2 hover:decoration-foreground"
			{...props}
		>
			{children}
		</a>
	),
	img: ImgOverride,
};

export interface ResponseProps {
	children: string;
	className?: string;
}

const sanitizeSchema = {
	...defaultSchema,
	attributes: {
		...defaultSchema.attributes,
		code: [
			...(defaultSchema.attributes?.code ?? []),
			["className", /^language-/, "math-inline", "math-display"],
		],
		span: [
			...(defaultSchema.attributes?.span ?? []),
			["className", "math-inline"],
		],
		div: [
			...(defaultSchema.attributes?.div ?? []),
			["className", "math-display"],
		],
		input: ["type", "checked", "disabled"],
	},
};

/** Normalize `\[...\]` and `\(...\)` outside fenced code blocks into `$` math delimiters. */
function normalizeMathDelimiters(markdown: string): string {
	const segments = markdown.split(/(```[\s\S]*?```)/g);
	return segments
		.map((seg, idx) => {
			if (idx % 2 === 1) return seg;
			return seg
				.replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner: string) => `$$\n${inner.trim()}\n$$`)
				.replace(/\\\((.+?)\\\)/g, (_m, inner: string) => `$${inner}$`);
		})
		.join("");
}

type UiFenceKind =
	| "bento"
	| "openui"
	| "chart"
	| "quiz"
	| "checklist"
	| "mermaid"
	| "images"
	| "map";

type Segment =
	| { kind: "markdown"; text: string }
	| { kind: "ui"; uiKind: UiFenceKind; body: string; closed: boolean };

const UI_FENCE_RE =
	/```(bento|grid|openui-lang|openui|chart|quiz|checklist|mermaid|images|image_gallery|map)[ \t]*\r?\n([\s\S]*?)(?:```|$)/gi;

function splitHybridSegments(raw: string): Segment[] {
	const out: Segment[] = [];
	let lastIndex = 0;
	UI_FENCE_RE.lastIndex = 0;

	let match: RegExpExecArray | null;
	while ((match = UI_FENCE_RE.exec(raw)) !== null) {
		const start = match.index;
		if (start > lastIndex) {
			const prose = raw.slice(lastIndex, start).trim();
			if (prose) out.push({ kind: "markdown", text: prose });
		}
		const fenceName = match[1]!.toLowerCase();
		const body = match[2] ?? "";
		const closed = match[0].endsWith("```");
		const uiKind: UiFenceKind =
			fenceName === "bento" || fenceName === "grid"
				? "bento"
				: fenceName === "openui" || fenceName === "openui-lang"
					? "openui"
					: fenceName === "image_gallery"
						? "images"
						: (fenceName as UiFenceKind);

		out.push({ kind: "ui", uiKind, body, closed });
		lastIndex = UI_FENCE_RE.lastIndex;
	}

	if (lastIndex < raw.length) {
		const tail = raw.slice(lastIndex).trim();
		if (tail) out.push({ kind: "markdown", text: tail });
	}
	return out;
}

function sizeToSpanHint(size: OpenUISizeHint): BentoSpanHint {
	if (size === "third") return 2;
	if (size === "half") return 3;
	if (size === "wide") return 4;
	if (size === "full") return 6;
	return "auto";
}

function renderUiItem(
	seg: Extract<Segment, { kind: "ui" }>,
	inBentoRow: boolean,
): { node: React.ReactNode; size: OpenUISizeHint } {
	const trimmed = seg.body.replace(/\n$/, "");

	if (seg.uiKind === "openui") {
		const meta = parseOpenUIMeta(trimmed);
		return {
			node: <OpenUIBlock lang={trimmed} compact={inBentoRow} />,
			size: meta.size,
		};
	}

	if (seg.uiKind === "mermaid") {
		if (!seg.closed) {
			return {
				node: (
					<div className="rounded-xl border border-border/60 bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
						Drawing diagram…
					</div>
				),
				size: "full",
			};
		}
		return {
			node: <MermaidBlock syntax={trimmed} />,
			size: "full",
		};
	}

	if (!seg.closed) {
		// Wait cleanly for JSON blocks to close, or show compact streaming placeholder
		return {
			node: (
				<div className="rounded-xl border border-border/60 bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
					Building interactive view…
				</div>
			),
			size: "half",
		};
	}

	try {
		const parsed = JSON.parse(trimmed) as Record<string, unknown>;
		const rawSize = String(parsed.size ?? parsed.span ?? "").toLowerCase();
		const size: OpenUISizeHint =
			rawSize === "third" || rawSize === "2"
				? "third"
				: rawSize === "half" || rawSize === "3"
					? "half"
					: rawSize === "wide" || rawSize === "4"
						? "wide"
						: seg.uiKind === "bento" || rawSize === "full" || rawSize === "6"
							? "full"
							: "auto";

		if (seg.uiKind === "bento") {
			return { node: <BentoBlock data={parsed} />, size: "full" };
		}
		if (seg.uiKind === "chart") {
			return {
				node: (
					<ChartBlock
						chartType={(parsed.chartType as "bar" | "line" | "pie") ?? "bar"}
						data={parsed.data ?? []}
						options={parsed.options as Record<string, unknown> | undefined}
					/>
				),
				size,
			};
		}
		if (seg.uiKind === "quiz") {
			return {
				node: <InteractiveBlock component="quiz" props={parsed} />,
				size,
			};
		}
		if (seg.uiKind === "checklist") {
			return {
				node: <InteractiveBlock component="checklist" props={parsed} />,
				size,
			};
		}
		if (seg.uiKind === "images" && Array.isArray(parsed.images)) {
			return {
				node: (
					<ImageGalleryBlock
						title={typeof parsed.title === "string" ? parsed.title : undefined}
						images={parsed.images as WebImageItem[]}
					/>
				),
				size: "full",
			};
		}
		if (seg.uiKind === "map" && Array.isArray(parsed.locations)) {
			return {
				node: (
					<MapBlock
						title={typeof parsed.title === "string" ? parsed.title : undefined}
						route={Boolean(parsed.route)}
						locations={parsed.locations as MapLocation[]}
					/>
				),
				size: "full",
			};
		}
	} catch {
		return {
			node: <CodeBlock language={seg.uiKind} code={trimmed} />,
			size: "full",
		};
	}

	return {
		node: <CodeBlock language={seg.uiKind} code={trimmed} />,
		size: "full",
	};
}

/** AI Elements `Response`: free-flow markdown + multi-column Bento & OpenUI hybrid layout. */
export function Response({ children, className }: ResponseProps) {
	const pastelEnabled = useSettingsStore(
		(s) => s.settings?.assistantPrefs?.pastelColorsEnabled ?? true,
	);
	const trimmed = children.trim();
	if (/^root\s*=\s*(Card|Stack)\s*\(/m.test(trimmed) && !trimmed.includes("```")) {
		return <OpenUIBlock lang={trimmed} />;
	}

	const segments = splitHybridSegments(children);
	const hasMultipleOrUi = segments.some((s) => s.kind === "ui");

	if (!hasMultipleOrUi) {
		const normalized = normalizeMathDelimiters(children);
		return (
			<div
				className={cn(
					pastelEnabled ? "opengpt-prose" : "",
					"min-w-0 max-w-full",
					className,
				)}
			>
				<ReactMarkdown
					remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: true }]]}
					rehypePlugins={[[rehypeSanitize, sanitizeSchema], rehypeKatex]}
					components={components}
				>
					{normalized}
				</ReactMarkdown>
			</div>
		);
	}

	// Group consecutive UI blocks into responsive 6-column Bento rows,
	// while markdown prose segments flow freely before, between, and after!
	const grouped: Array<
		| { kind: "markdown"; text: string }
		| { kind: "ui-group"; items: Array<Extract<Segment, { kind: "ui" }>> }
	> = [];

	for (const seg of segments) {
		if (seg.kind === "markdown") {
			grouped.push(seg);
		} else {
			const prev = grouped[grouped.length - 1];
			if (prev && prev.kind === "ui-group" && seg.uiKind !== "bento") {
				prev.items.push(seg);
			} else if (seg.uiKind === "bento") {
				grouped.push({ kind: "ui-group", items: [seg] });
			} else {
				grouped.push({ kind: "ui-group", items: [seg] });
			}
		}
	}

	return (
		<div
			className={cn(
				pastelEnabled ? "opengpt-prose" : "",
				"min-w-0 max-w-full space-y-2.5",
				className,
			)}
		>
			{grouped.map((g, gIdx) => {
				if (g.kind === "markdown") {
					const normalized = normalizeMathDelimiters(g.text);
					return (
						<ReactMarkdown
							key={`md-${gIdx}`}
							remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: true }]]}
							rehypePlugins={[[rehypeSanitize, sanitizeSchema], rehypeKatex]}
							components={components}
						>
							{normalized}
						</ReactMarkdown>
					);
				}

				if (g.items.length === 1 && g.items[0]!.uiKind === "bento") {
					const rendered = renderUiItem(g.items[0]!, false);
					return <div key={`bento-${gIdx}`}>{rendered.node}</div>;
				}

				const inRow = g.items.length > 1;
				const renderedItems = g.items.map((item) => renderUiItem(item, inRow));
				const balancedSpans = computeBalancedBentoSpans(
					renderedItems.map((r) => sizeToSpanHint(r.size)),
				);
				return (
					<div
						key={`row-${gIdx}`}
						className="grid grid-cols-1 items-stretch gap-2.5 md:grid-cols-6"
					>
						{renderedItems.map((rendered, i) => {
							const spanClass = spanToColClass(balancedSpans[i] ?? 6);
							return (
								<div key={`ui-${gIdx}-${i}`} className={cn("min-w-0", spanClass)}>
									{rendered.node}
								</div>
							);
						})}
					</div>
				);
			})}
		</div>
	);
}
