import type { ContentBlock } from "@/lib/blocks";
import { BlockRuntimeContext } from "@/components/message-renderer/block-context";
import { ChartBlock } from "@/components/ui-blocks/chart-block";
import { CodeBlock } from "@/components/ui-blocks/code-block";
import { ImageGalleryBlock } from "@/components/ui-blocks/image-gallery-block";
import { InteractiveBlock } from "@/components/ui-blocks/interactive-block";
import { MapBlock } from "@/components/ui-blocks/map-block";
import { MarkdownBlock } from "@/components/ui-blocks/markdown-block";
import { MermaidBlock } from "@/components/ui-blocks/mermaid-block";
import { OpenUIBlock } from "@/components/ui-blocks/openui-block";
import { TableBlock } from "@/components/ui-blocks/table-block";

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
		case "chart":
			return (
				<ChartBlock
					chartType={block.chartType}
					data={block.data}
					options={block.options}
				/>
			);
		case "interactive":
			return (
				<InteractiveBlock
					component={block.component}
					props={block.props}
				/>
			);
		case "openuI":
			return <OpenUIBlock lang={block.lang} />;
		case "image_gallery":
			return (
				<ImageGalleryBlock
					title={block.title}
					images={block.images}
				/>
			);
		case "diagram":
			return <MermaidBlock syntax={block.syntax} title={block.title} />;
		case "map":
			return (
				<MapBlock
					title={block.title}
					route={block.route}
					locations={block.locations}
				/>
			);
		case "image":
			return (
				<figure className="my-3">
					{/* eslint-disable-next-line @next/next/no-img-element */}
					<img
						src={block.src}
						alt={block.alt ?? ""}
						className="max-h-96 max-w-full rounded-xl"
					/>
					{block.caption ? (
						<figcaption className="mt-1.5 text-xs text-muted-foreground">
							{block.caption}
						</figcaption>
					) : null}
				</figure>
			);
		case "citation":
			return (
				<a
					href={block.url}
					target="_blank"
					rel="noopener noreferrer"
					className="my-1.5 inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/40 px-3 py-1 text-xs text-foreground hover:bg-muted"
				>
					<span className="font-medium">{block.title ?? block.url}</span>
				</a>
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
	conversationId?: string;
	isStreaming?: boolean;
}

export function BlockRenderer({
	blocks,
	conversationId,
	isStreaming,
}: BlockRendererProps) {
	return (
		<BlockRuntimeContext.Provider value={{ conversationId, isStreaming }}>
			{blocks.map((block, i) => (
				<BlockView key={`${block.type}-${i}`} block={block} />
			))}
		</BlockRuntimeContext.Provider>
	);
}
