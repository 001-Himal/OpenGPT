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
});

export const FileBlockSchema = z.object({
	type: z.literal("file"),
	fileId: z.string(),
	name: z.string(),
});

export const InteractiveBlockSchema = z.object({
	type: z.literal("interactive"),
	component: z.enum(["counter", "calculator", "toggle-group"]),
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
 * Validate unknown input into ContentBlock[]. Invalid/unknown shapes fall
 * back to a plain-text block (`String(input ?? '')`) — never throws, so a
 * corrupt/provider-misbehaving payload can never crash the renderer.
 * Array items are validated individually; invalid items become text blocks
 * in place (position-preserving). An empty array stays empty.
 */
export function parseBlocks(input: unknown): ContentBlock[] {
	if (Array.isArray(input)) {
		return input.map((item) => {
			const parsed = ContentBlockSchema.safeParse(item);
			return parsed.success ? parsed.data : { type: "text" as const, text: toText(item) };
		});
	}

	const parsed = ContentBlockSchema.safeParse(input);
	if (parsed.success) return [parsed.data];
	return [{ type: "text", text: toText(input) }];
}
