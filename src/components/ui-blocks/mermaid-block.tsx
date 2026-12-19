"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, Code2, Copy, Eye } from "lucide-react";

import { CanvasIcon } from "@/components/icons/chatgpt-icons";
import { cn } from "@/lib/utils";
import { useSettingsStore } from "@/stores/settings-store";
import { useUiStore } from "@/stores/ui-store";

export interface MermaidBlockProps {
	syntax: string;
	title?: string;
	className?: string;
}

/**
 * Renders Mermaid architecture, flowchart, sequence, state, class, and ER diagrams
 * safely via sandboxed SVG data URI inside an <img> tag (ZERO dangerouslySetInnerHTML).
 */
export function MermaidBlock({ syntax, title, className }: MermaidBlockProps) {
	const theme = useSettingsStore((s) => s.settings?.theme);
	const openCanvas = useUiStore((s) => s.openCanvas);
	const reactId = useId();
	const safeId = useMemo(
		() => `opengpt-mmd-${reactId.replace(/[^a-zA-Z0-9_-]/g, "")}`,
		[reactId],
	);

	const [svgDataUrl, setSvgDataUrl] = useState<string | null>(null);
	const [renderError, setRenderError] = useState<string | null>(null);
	const [showSource, setShowSource] = useState(false);
	const [copied, setCopied] = useState(false);
	const copyTimer = useRef<number | undefined>(undefined);

	const isDark = theme !== "light";

	useEffect(() => {
		let cancelled = false;
		const src = syntax.trim();
		if (!src) {
			setSvgDataUrl(null);
			setRenderError(null);
			return;
		}
		void (async () => {
			try {
				const mermaidMod = await import("mermaid");
				const mermaid = mermaidMod.default;
				mermaid.initialize({
					startOnLoad: false,
					securityLevel: "strict",
					theme: isDark ? "dark" : "default",
					fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
				});
				const renderId = `${safeId}-${Math.random().toString(36).slice(2, 7)}`;
				const { svg } = await mermaid.render(renderId, src);
				if (cancelled) return;
				const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
				setSvgDataUrl(url);
				setRenderError(null);
			} catch (err) {
				if (cancelled) return;
				setSvgDataUrl(null);
				setRenderError(
					err instanceof Error ? err.message.split("\n")[0] ?? "Syntax error" : "Could not render diagram",
				);
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [syntax, isDark, safeId]);

	useEffect(() => {
		return () => {
			if (copyTimer.current !== undefined) window.clearTimeout(copyTimer.current);
		};
	}, []);

	const handleCopy = async () => {
		try {
			await navigator.clipboard.writeText(syntax);
		} catch {
			return;
		}
		setCopied(true);
		if (copyTimer.current !== undefined) window.clearTimeout(copyTimer.current);
		copyTimer.current = window.setTimeout(() => setCopied(false), 1500);
	};

	return (
		<div
			className={cn(
				"my-2.5 min-w-0 max-w-full overflow-hidden rounded-xl border",
				isDark
					? "border-violet-300/20 bg-violet-300/[0.04]"
					: "border-violet-200/85 bg-violet-50/55",
				className,
			)}
		>
			<div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-3 py-1.5 text-xs">
				<div className="flex min-w-0 items-center gap-2">
					<span className="rounded-full bg-violet-100/90 px-2 py-0.5 text-[10px] font-medium text-violet-800 dark:bg-violet-300/15 dark:text-violet-200">
						Diagram
					</span>
					{title ? (
						<span className="truncate font-medium text-foreground">{title}</span>
					) : null}
				</div>
				<div className="flex shrink-0 items-center gap-1">
					<button
						type="button"
						onClick={() => setShowSource((s) => !s)}
						className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-[var(--sidebar-hover)] hover:text-foreground"
					>
						{showSource ? <Eye className="size-3" /> : <Code2 className="size-3" />}
						<span>{showSource ? "Diagram" : "Source"}</span>
					</button>
					<button
						type="button"
						onClick={() =>
							openCanvas({
								title: title ?? "Mermaid Diagram",
								language: "mermaid",
								content: syntax,
								viewMode: "edit",
							})
						}
						className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-[var(--sidebar-hover)] hover:text-foreground"
					>
						<CanvasIcon className="size-3" />
						<span className="hidden sm:inline">Canvas</span>
					</button>
					<button
						type="button"
						onClick={handleCopy}
						aria-label="Copy mermaid source"
						className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-[var(--sidebar-hover)] hover:text-foreground"
					>
						{copied ? <Check className="size-3" /> : <Copy className="size-3" />}
						<span>{copied ? "Copied" : "Copy"}</span>
					</button>
				</div>
			</div>

			{!showSource && svgDataUrl ? (
				<div className="flex min-w-0 items-center justify-center overflow-hidden p-3">
					{/* Safe sandboxed SVG via img data URI (no script execution) */}
					{/* eslint-disable-next-line @next/next/no-img-element */}
					<img
						src={svgDataUrl}
						alt={title ?? "Mermaid diagram"}
						className="max-h-[460px] w-full max-w-full object-contain"
					/>
				</div>
			) : (
				<div className="p-3">
					{renderError && !showSource ? (
						<p className="mb-2 text-[11px] text-amber-600 dark:text-amber-300">
							Diagram preview unavailable: {renderError}
						</p>
					) : null}
					<pre className="max-w-full whitespace-pre-wrap break-words rounded-lg bg-muted/40 p-2.5 font-mono text-[11.5px] leading-relaxed text-foreground/90">
						{syntax.trim()}
					</pre>
				</div>
			)}
		</div>
	);
}
