"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Eye } from "lucide-react";

import { CanvasIcon } from "@/components/icons/chatgpt-icons";
import { cn } from "@/lib/utils";
import { useUiStore } from "@/stores/ui-store";

export interface CodeBlockProps {
	language: string;
	code: string;
	filename?: string;
	className?: string;
}

export function CodeBlock({
	language,
	code,
	filename,
	className,
}: CodeBlockProps) {
	const openCanvas = useUiStore((s) => s.openCanvas);
	const [html, setHtml] = useState<string | null>(null);
	const [copied, setCopied] = useState(false);
	const [previewSvg, setPreviewSvg] = useState(
		language.toLowerCase() === "svg",
	);
	const copiedTimer = useRef<number | undefined>(undefined);

	useEffect(() => {
		let cancelled = false;
		setHtml(null);
		void (async () => {
			try {
				const { codeToHtml } = await import("shiki");
				const out = await codeToHtml(code, {
					lang: language || "text",
					theme: "github-dark",
				});
				if (!cancelled) setHtml(out);
			} catch {
				if (!cancelled) setHtml(null);
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [code, language]);

	useEffect(() => {
		return () => {
			if (copiedTimer.current !== undefined) {
				window.clearTimeout(copiedTimer.current);
			}
		};
	}, []);

	const handleCopy = async () => {
		try {
			await navigator.clipboard.writeText(code);
		} catch {
			return;
		}
		setCopied(true);
		if (copiedTimer.current !== undefined) {
			window.clearTimeout(copiedTimer.current);
		}
		copiedTimer.current = window.setTimeout(() => setCopied(false), 1500);
	};

	const label = filename ?? (language || "text");
	const isSvg = language.toLowerCase() === "svg" && code.trim().startsWith("<svg");
	const svgDataUrl = isSvg
		? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(code)}`
		: null;

	return (
		<div
			data-testid="code-block"
			className={cn(
				"my-4 overflow-hidden rounded-xl border border-border bg-[#0d1117] text-[#e6edf3]",
				className,
			)}
		>
			<div className="flex items-center justify-between gap-2 bg-[#161b22] px-4 py-2 text-xs text-[#8b949e]">
				<span className="min-w-0 truncate font-mono font-medium">{label}</span>
				<div className="flex shrink-0 items-center gap-1">
					{isSvg ? (
						<button
							type="button"
							onClick={() => setPreviewSvg((p) => !p)}
							className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-[#8b949e] transition-colors hover:bg-white/10 hover:text-white"
						>
							<Eye className="size-3.5" aria-hidden="true" />
							<span>{previewSvg ? "Code" : "Preview"}</span>
						</button>
					) : null}
					<button
						type="button"
						onClick={() =>
							openCanvas({
								title: filename ?? `${language || "Code"} snippet`,
								language: language || "text",
								content: code,
								viewMode: "edit",
							})
						}
						className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-[#8b949e] transition-colors hover:bg-white/10 hover:text-white"
					>
						<CanvasIcon className="size-3.5" aria-hidden="true" />
						<span className="hidden sm:inline">Canvas</span>
					</button>
					<button
						type="button"
						onClick={handleCopy}
						aria-label="Copy code"
						title="Copy code"
						className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-[#8b949e] transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
					>
						{copied ? (
							<Check className="size-3.5" aria-hidden="true" />
						) : (
							<Copy className="size-3.5" aria-hidden="true" />
						)}
						<span>{copied ? "Copied" : "Copy code"}</span>
					</button>
				</div>
			</div>
			{previewSvg && svgDataUrl ? (
				<div className="flex items-center justify-center bg-white/5 p-6">
					{/* Safe sandboxed SVG via img data URI (no script execution) */}
					{/* eslint-disable-next-line @next/next/no-img-element */}
					<img src={svgDataUrl} alt="Generated SVG" className="max-h-80 max-w-full" />
				</div>
			) : html ? (
				<div
					className="overflow-x-auto [&>pre]:m-0 [&>pre]:overflow-visible [&>pre]:!bg-transparent [&>pre]:p-4 [&>pre]:text-[13.5px] [&>pre]:leading-6"
					dangerouslySetInnerHTML={{ __html: html }}
				/>
			) : (
				<pre className="overflow-x-auto p-4 text-[13.5px] leading-6 text-[#e6edf3]">
					<code>{code}</code>
				</pre>
			)}
		</div>
	);
}
