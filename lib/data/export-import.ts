import { z } from "zod";

import type { ContentBlock } from "../blocks";
import {
	ClientConversationSchema,
	ClientMessageSchema,
	ClientProjectSchema,
	ClientSettingsSchema,
	type ClientConversation,
	type ClientMessage,
	type ClientProject,
	type ClientSettings,
} from "../sync/protocol";

/**
 * Export/import bundle (Task 10 brief, normative): the version-1 JSON
 * shape produced by GET /api/data/export and consumed by
 * POST /api/data/import. Conversations/messages/projects/settings reuse
 * the sync protocol schemas (lib/sync/protocol.ts); memories/attachments
 * are loose rows validated only for a non-empty `id` (extra fields pass
 * through untouched — Phase 1 does not restore them server-side).
 *
 * Pure client-safe module (no server deps): browser and server both
 * import it. `parseExportBundle` validates EVERYTHING before returning
 * and throws `ExportImportError` on any failure — no partial bundles.
 */

export class ExportImportError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ExportImportError";
	}
}

const IdSchema = z.string().min(1).max(128);

/** Loose memory/attachment row: only `id` is validated, the rest passes through. */
const LooseRowSchema = z.looseObject({ id: IdSchema });

export const ExportBundleSchema = z.object({
	version: z.literal(1),
	exportedAt: z.string().min(1),
	data: z.object({
		conversations: z.array(ClientConversationSchema),
		messages: z.array(ClientMessageSchema),
		projects: z.array(ClientProjectSchema),
		memories: z.array(LooseRowSchema),
		attachments: z.array(LooseRowSchema),
		settings: ClientSettingsSchema.nullable(),
	}),
});

export type ExportBundle = z.infer<typeof ExportBundleSchema>;

/** Input rows accepted by {@link buildExportBundle} (all arrays optional). */
export interface ExportBundleDataInput {
	conversations?: ClientConversation[];
	messages?: ClientMessage[];
	projects?: ClientProject[];
	memories?: unknown[];
	attachments?: unknown[];
	settings?: ClientSettings | null;
}

/**
 * Build a validated v1 bundle from client-shape rows. Omitted arrays
 * default to `[]` and omitted settings to `null`. `exportedAt` defaults
 * to now (ISO) and can be pinned by tests/callers. The result is run
 * through the schema, so invalid rows throw `ExportImportError` instead
 * of producing a bundle that `parseExportBundle` would later reject.
 */
export function buildExportBundle(
	data: ExportBundleDataInput,
	exportedAt: string = new Date().toISOString(),
): ExportBundle {
	const candidate = {
		version: 1 as const,
		exportedAt,
		data: {
			conversations: data.conversations ?? [],
			messages: data.messages ?? [],
			projects: data.projects ?? [],
			memories: data.memories ?? [],
			attachments: data.attachments ?? [],
			settings: data.settings ?? null,
		},
	};
	const parsed = ExportBundleSchema.safeParse(candidate);
	if (!parsed.success) {
		throw new ExportImportError(
			`Invalid export data: ${formatIssues(parsed.error)}`,
		);
	}
	return parsed.data;
}

/**
 * Validate unknown JSON into an {@link ExportBundle}. Throws
 * `ExportImportError` (message string) on ANY validation failure.
 */
export function parseExportBundle(json: unknown): ExportBundle {
	const parsed = ExportBundleSchema.safeParse(json);
	if (!parsed.success) {
		throw new ExportImportError(
			`Invalid export bundle: ${formatIssues(parsed.error)}`,
		);
	}
	return parsed.data;
}

function formatIssues(error: z.ZodError): string {
	return error.issues
		.map((issue) => {
			const path = issue.path.length > 0 ? issue.path.join(".") : "bundle";
			return `${path}: ${issue.message}`;
		})
		.join("; ");
}

/**
 * Number of rows `importUserData` can import/skip from a bundle:
 * conversations + messages + projects. The settings upsert is not
 * counted (it updates in place on re-import), and memories/attachments
 * are exported for completeness but not restored in Phase 1.
 */
export function importedCount(bundle: ExportBundle): number {
	return (
		bundle.data.conversations.length +
		bundle.data.messages.length +
		bundle.data.projects.length
	);
}

// ---------------------------------------------------------------------------
// Markdown rendering
// ---------------------------------------------------------------------------

/** Structural minimum for markdown export (accepts full client rows). */
export interface MarkdownConversation {
	id: string;
	title: string;
	providerId?: string | null;
	modelId?: string | null;
	createdAt?: number | null;
}

/** Structural minimum for markdown export (accepts full client rows). */
export interface MarkdownMessage {
	role: string;
	createdAt?: number | null;
	blocks: ContentBlock[];
}

function isoTime(epochMs: number | null | undefined): string {
	if (typeof epochMs !== "number" || !Number.isFinite(epochMs)) return "";
	try {
		return new Date(epochMs).toISOString();
	} catch {
		return String(epochMs ?? "");
	}
}

/**
 * Block text extraction for markdown export (same pattern as the
 * message-copy extraction in components/message-renderer/block-renderer.tsx):
 * text/markdown raw, code fenced with its language, tables as pipe
 * lines. Reserved/unknown blocks fall back to a safe text form and
 * never throw.
 */
function blockToMarkdown(block: ContentBlock): string {
	switch (block.type) {
		case "text":
			return block.text;
		case "markdown":
			return block.markdown;
		case "code":
			return `\`\`\`${block.language}\n${block.code}\n\`\`\``;
		case "table": {
			const lines = [
				`| ${block.columns.join(" | ")} |`,
				`| ${block.columns.map(() => "---").join(" | ")} |`,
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

/**
 * One conversation as markdown: `# {title}`, a meta line with id /
 * created ISO / model, then per message `## {role} · {ISO time}` plus
 * the extracted block text. Message order is preserved as passed in.
 */
export function conversationToMarkdown(
	conv: MarkdownConversation,
	messages: MarkdownMessage[],
): string {
	const model =
		conv.providerId && conv.modelId
			? `${conv.providerId}/${conv.modelId}`
			: (conv.modelId ?? conv.providerId ?? "");
	const lines: string[] = [
		`# ${conv.title}`,
		"",
		`ID: ${conv.id} · Created: ${isoTime(conv.createdAt)} · Model: ${model}`,
	];
	for (const message of messages) {
		lines.push("", `## ${message.role} · ${isoTime(message.createdAt)}`, "");
		const body = (message.blocks ?? []).map(blockToMarkdown).join("\n\n");
		if (body.length > 0) lines.push(body);
	}
	return lines.join("\n");
}
