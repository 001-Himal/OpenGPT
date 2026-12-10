import type { ContentBlock } from "@/lib/blocks";
import { CodeBlock } from "@/components/ui-blocks/code-block";
import { MarkdownBlock } from "@/components/ui-blocks/markdown-block";
import { TableBlock } from "@/components/ui-blocks/table-block";

/**
 * Plain-text extraction for Copy actions (Task 8 brief): text/markdown/
 * code contribute their payload, tables become pipe-joined lines, blocks
 * join with a blank line. Unknown/reserved blocks fall back to a safe
 * text representation and never throw.
 */
export function blocksToPlainText(blocks: ContentBlock[]): string {
	return blocks.map(blockToPlainText).join("\n\n");
}

function blockToPlainText(block: ContentBlock): string {
	switch (block.type) {
		case "text":
			return block.text;
		case "markdown":
			return block.markdown;
		case "code":
			return block.code;
		case "table": {
			const lines = [
				`| ${block.columns.join(" | ")} |`,
				...block.rows.map((row) => `| ${row.join(" | ")} |`),
			];
			return lines.join("\n");
		}
		default:
			return fallbackText(block);
	}
}

/** Safe text fallback for reserved/unknown blocks (chart/openuI/...). */
function fallbackText(block: ContentBlock): string {
	const record = block as unknown as Record<string, unknown>;
	const keys = [
		"text",
		"markdown",
		"code",
		"title",
		"snippet",
		"name",
		"component",
		"tool",
		"url",
		"src",
		"alt",
		"caption",
	] as const;
	for (const key of keys) {
		const value = record[key];
		if (typeof value === "string" && value.length > 0) return value;
	}
	try {
		const json = JSON.stringify(block);
		return json.length > 0 ? json : block.type;
	} catch {
		return block.type;
	}
}

function BlockView({ block }: { block: ContentBlock }) {
	switch (block.type) {
		case "text":
			// Chat-route text blocks are markdown-ish; render consistently.
			return <MarkdownBlock markdown={block.text} />;
		case "markdown":
			return <MarkdownBlock markdown={block.markdown} />;
		case "code":
			return (
				<CodeBlock
					language={block.language}
					code={block.code}
					filename={block.filename}
				/>
			);
		case "table":
			return (
				<TableBlock
					columns={block.columns}
					rows={block.rows}
					caption={block.caption}
				/>
			);
		default:
			return (
				<p className="whitespace-pre-wrap text-[15px] leading-7 text-foreground">
					{fallbackText(block)}
				</p>
			);
	}
}

export interface BlockRendererProps {
	blocks: ContentBlock[];
}

/** Switch over typed content blocks; reserved types render safe text. */
export function BlockRenderer({ blocks }: BlockRendererProps) {
	return (
		<>
			{blocks.map((block, i) => (
				<BlockView key={`${block.type}-${i}`} block={block} />
			))}
		</>
	);
}
