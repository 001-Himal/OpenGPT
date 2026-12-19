import { z } from "zod";

/**
 * Typed content blocks (prd.md §9). Models never emit arbitrary HTML/JSX;
 * every block is Zod-validated before rendering/storage. Phase 1 renders
 * text/markdown/code/table; the remaining variants are schema-reserved so
 * stored messages stay forward-compatible (chart/image/file/interactive/
 * openuI/citation/tool_call/tool_result render in later phases).
 */
export const TextBlockSchema = z.object({
	type: z.literal("text"),
	text: z.string(),
});

export const MarkdownBlockSchema = z.object({
	type: z.literal("markdown"),
	markdown: z.string(),
});

export const CodeBlockSchema = z.object({
	type: z.literal("code"),
	language: z.string(),
	code: z.string(),
	filename: z.string().optional(),
});

export const TableBlockSchema = z.object({
	type: z.literal("table"),
	columns: z.array(z.string()),
	rows: z.array(z.array(z.string())),
	caption: z.string().optional(),
});

export const ChartBlockSchema = z.object({
	type: z.literal("chart"),
	chartType: z.enum(["bar", "line", "pie"]),
	data: z.unknown(),
	options: z.record(z.string(), z.unknown()).optional(),
});

export const ImageBlockSchema = z.object({
	type: z.literal("image"),
	src: z.string(),
	alt: z.string().optional(),
	caption: z.string().optional(),
	sourceUrl: z.string().optional(),
	isGenerated: z.boolean().optional(),
});

export const ImageGalleryBlockSchema = z.object({
	type: z.literal("image_gallery"),
	title: z.string().optional(),
	images: z.array(
		z.object({
			url: z.string(),
			thumbUrl: z.string().optional(),
			title: z.string().optional(),
			sourceUrl: z.string().optional(),
			sourceDomain: z.string().optional(),
			author: z.string().optional(),
			license: z.string().optional(),
			isGenerated: z.boolean().optional(),
		}),
	),
});

export const DiagramBlockSchema = z.object({
	type: z.literal("diagram"),
	syntax: z.string(),
	title: z.string().optional(),
});

export const MapBlockSchema = z.object({
	type: z.literal("map"),
	title: z.string().optional(),
	route: z.boolean().optional(),
	locations: z.array(
		z.object({
			name: z.string(),
			lat: z.number(),
			lng: z.number(),
			time: z.string().optional(),
			note: z.string().optional(),
			category: z.string().optional(),
		}),
	),
});

export const FileBlockSchema = z.object({
	type: z.literal("file"),
	fileId: z.string(),
	name: z.string(),
});

export const InteractiveBlockSchema = z.object({
	type: z.literal("interactive"),
	component: z.enum(["counter", "calculator", "toggle-group", "quiz", "checklist"]),
	props: z.record(z.string(), z.unknown()),
});

export const OpenUIBlockSchema = z.object({
	type: z.literal("openuI"),
	lang: z.string(),
});

export const CitationBlockSchema = z.object({
	type: z.literal("citation"),
	url: z.string(),
	title: z.string().optional(),
	snippet: z.string().optional(),
});

export const ToolCallBlockSchema = z.object({
	type: z.literal("tool_call"),
	tool: z.string(),
	args: z.unknown(),
	callId: z.string(),
});

export const ToolResultBlockSchema = z.object({
	type: z.literal("tool_result"),
	tool: z.string(),
	callId: z.string(),
	result: z.unknown(),
	ok: z.boolean(),
});

export const ContentBlockSchema = z.discriminatedUnion("type", [
	TextBlockSchema,
	MarkdownBlockSchema,
	CodeBlockSchema,
	TableBlockSchema,
	ChartBlockSchema,
	ImageBlockSchema,
	ImageGalleryBlockSchema,
	DiagramBlockSchema,
	MapBlockSchema,
	FileBlockSchema,
	InteractiveBlockSchema,
	OpenUIBlockSchema,
	CitationBlockSchema,
	ToolCallBlockSchema,
	ToolResultBlockSchema,
]);

export type ContentBlock = z.infer<typeof ContentBlockSchema>;
export type TextBlock = z.infer<typeof TextBlockSchema>;
export type MarkdownBlock = z.infer<typeof MarkdownBlockSchema>;
export type CodeBlock = z.infer<typeof CodeBlockSchema>;
export type TableBlock = z.infer<typeof TableBlockSchema>;
export type ChartBlock = z.infer<typeof ChartBlockSchema>;
export type ImageBlock = z.infer<typeof ImageBlockSchema>;
export type ImageGalleryBlock = z.infer<typeof ImageGalleryBlockSchema>;
export type DiagramBlock = z.infer<typeof DiagramBlockSchema>;
export type MapBlock = z.infer<typeof MapBlockSchema>;
export type FileBlock = z.infer<typeof FileBlockSchema>;
export type InteractiveBlock = z.infer<typeof InteractiveBlockSchema>;
export type OpenUIBlock = z.infer<typeof OpenUIBlockSchema>;
export type CitationBlock = z.infer<typeof CitationBlockSchema>;
export type ToolCallBlock = z.infer<typeof ToolCallBlockSchema>;
export type ToolResultBlock = z.infer<typeof ToolResultBlockSchema>;

function toText(value: unknown): string {
	try {
		return String(value ?? "");
	} catch {
		return "";
	}
}

/**
 * Parse a single unknown item: Zod-validate, else text-fallback. The
 * per-item try/catch guards hostile inputs (throwing getters/proxies)
 * that can make even `safeParse` throw — one bad item degrades to text
 * in place instead of taking down the whole list (prd.md §9).
 */
function parseBlockItem(item: unknown): ContentBlock {
	try {
		const parsed = ContentBlockSchema.safeParse(item);
		return parsed.success ? parsed.data : { type: "text" as const, text: toText(item) };
	} catch {
		return { type: "text" as const, text: toText(item) };
	}
}

/**
 * Validate unknown input into ContentBlock[]. Invalid/unknown shapes fall
 * back to a plain-text block (`String(input ?? '')`) — never throws, so a
 * corrupt/provider-misbehaving payload can never crash the renderer.
 * Array items are validated individually; invalid items become text blocks
 * in place (position-preserving). An empty array stays empty.
 */
export function parseBlocks(input: unknown): ContentBlock[] {
	try {
		if (Array.isArray(input)) {
			return input.map((item) => parseBlockItem(item));
		}
		return [parseBlockItem(input)];
	} catch {
		// Last-resort guard (e.g. Array.isArray/map on a hostile proxy):
		// whole-input text fallback, never throw (prd.md §9).
		return [{ type: "text", text: toText(input) }];
	}
}

/**
 * Render choke point for stored message blocks (final-review fix):
 * `MessageItem` runs every persisted `message.blocks` through this
 * (→ `parseBlocks`) before `BlockRenderer`, so malformed/provider/
 * import payloads degrade to text instead of crashing the thread.
 */
export function parseBlocksForMessage(blocks: unknown): ContentBlock[] {
	return parseBlocks(blocks);
}
