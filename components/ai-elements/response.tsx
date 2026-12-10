"use client";

import ReactMarkdown, { type Components } from "react-markdown";
import rehypeKatex from "rehype-katex";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";

import { CodeBlock } from "@/components/ui-blocks/code-block";
import { cn } from "@/lib/utils";

/**
 * Hand-vendored minimal equivalent of the Vercel AI Elements `Response`
 * primitive (Task 8 brief fallback — see task-8-report.md). Official
 * `Response` renders via streamdown; ours uses the brief-mandated
 * pipeline instead: react-markdown + remark-gfm + rehype-sanitize +
 * rehype-katex, with fenced code routed to CodeBlock, tables wrapped in
 * an overflow-x-auto scroll box, safe external links, and plain images.
 */
function CodeOverride({
	className,
	children,
	...props
}: React.ComponentProps<"code">) {
	const match = /language-([\w-]+)/.exec(className ?? "");
	const text = String(children ?? "").replace(/\n$/, "");
	const isBlock = Boolean(match) || text.includes("\n");
	if (isBlock) {
		return <CodeBlock language={match?.[1] ?? ""} code={text} />;
	}
	return (
		<code
			className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]"
			{...props}
		>
			{children}
		</code>
	);
}

function ImgOverride(props: React.ComponentProps<"img">) {
	const { alt, ...rest } = props;
	return (
		// Plain <img> per brief (remote/model images, no next/image sizing).
		// eslint-disable-next-line @next/next/no-img-element
		<img alt={alt ?? ""} className="max-w-full rounded-lg" {...rest} />
	);
}

const components: Components = {
	code: CodeOverride,
	// CodeBlock renders its own <pre>; unwrap react-markdown's default one.
	pre: ({ children }) => <>{children}</>,
	table: ({ children }) => (
		<div
			data-testid="table-scroll"
			className="my-4 max-w-full overflow-x-auto rounded-lg border border-border"
		>
			<table className="w-full border-collapse text-sm">{children}</table>
		</div>
	),
	th: ({ children, ...props }) => (
		<th
			className="border-b border-border bg-muted/60 px-3 py-2 text-left font-medium"
			{...props}
		>
			{children}
		</th>
	),
	td: ({ children, ...props }) => (
		<td className="border-b border-border px-3 py-2" {...props}>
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

/** AI Elements `Response`: markdown text → sanitized, highlighted HTML. */
export function Response({ children, className }: ResponseProps) {
	return (
		<div className={cn("min-w-0 max-w-full", className)}>
			<ReactMarkdown
				remarkPlugins={[remarkGfm]}
				rehypePlugins={[rehypeSanitize, rehypeKatex]}
				components={components}
			>
				{children}
			</ReactMarkdown>
		</div>
	);
}
