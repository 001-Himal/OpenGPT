"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

import { cn } from "@/lib/utils";

export interface CodeBlockProps {
	language: string;
	code: string;
	filename?: string;
	className?: string;
}

/**
 * Shiki-highlighted code block (Task 8 brief): async `codeToHtml`
 * (dynamic import, single `github-dark` theme) with a plain `<pre>`
 * fallback while loading, on error, or for unknown languages. Header
 * shows `filename ?? language` plus a transiently-confirming Copy button.
 */
export function CodeBlock({
	language,
	code,
	filename,
	className,
}: CodeBlockProps) {
	const [html, setHtml] = useState<string | null>(null);
	const [copied, setCopied] = useState(false);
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
			// Clipboard unavailable/denied — nothing else sensible to do.
			return;
		}
		setCopied(true);
		if (copiedTimer.current !== undefined) {
			window.clearTimeout(copiedTimer.current);
		}
		copiedTimer.current = window.setTimeout(() => setCopied(false), 1500);
	};

	const label = filename ?? language;

	return (
		<div
			data-testid="code-block"
			className={cn(
				"my-4 overflow-hidden rounded-xl border border-border bg-[#0d1117] text-foreground",
				className,
			)}
		>
			<div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-2 text-xs text-muted-foreground">
				<span className="min-w-0 truncate font-medium">{label}</span>
				<button
					type="button"
					onClick={handleCopy}
					aria-label="Copy code"
					title="Copy code"
					className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/40"
				>
					{copied ? (
						<Check className="size-3.5" aria-hidden="true" />
					) : (
						<Copy className="size-3.5" aria-hidden="true" />
					)}
					<span>{copied ? "Copied" : "Copy"}</span>
				</button>
			</div>
			{html ? (
				<div
					className="overflow-x-auto [&>pre]:m-0 [&>pre]:overflow-visible [&>pre]:p-4 [&>pre]:text-sm [&>pre]:leading-6"
					dangerouslySetInnerHTML={{ __html: html }}
				/>
			) : (
				<pre className="overflow-x-auto p-4 text-sm leading-6 text-foreground">
					<code>{code}</code>
				</pre>
			)}
		</div>
	);
}
