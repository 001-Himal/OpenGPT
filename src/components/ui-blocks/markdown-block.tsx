import { Response } from "@/components/ai-elements/response";
import { cn } from "@/lib/utils";

export interface MarkdownBlockProps {
	markdown: string;
	className?: string;
}

/**
 * Markdown block (Task 8 brief): renders through the AI Elements
 * `Response` pipeline (react-markdown + remark-gfm + rehype-sanitize +
 * rehype-katex; fenced code → CodeBlock, tables scroll-wrapped) under
 * ChatGPT-ish prose sizing using theme tokens (no typography plugin).
 */
export function MarkdownBlock({ markdown, className }: MarkdownBlockProps) {
	return (
		<div
			className={cn(
				"min-w-0 text-[15px] leading-7 text-foreground [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&_h1]:mt-6 [&_h1]:mb-3 [&_h1]:text-xl [&_h1]:font-semibold [&_h2]:mt-5 [&_h2]:mb-2 [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:mt-4 [&_h3]:mb-2 [&_h3]:text-base [&_h3]:font-semibold [&_li]:my-1 [&_ol]:my-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-3 [&_ul]:my-3 [&_ul]:list-disc [&_ul]:pl-6 [&_blockquote]:my-3 [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-4 [&_blockquote]:text-muted-foreground [&_hr]:my-6 [&_hr]:border-border",
				className,
			)}
		>
			<Response>{markdown}</Response>
		</div>
	);
}
