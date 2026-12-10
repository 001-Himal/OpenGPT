import type { ContentBlock } from "../blocks";
import type { Conversation, Message, Settings } from "../../types/index";

/**
 * Context assembler (Task 6 brief, normative).
 *
 * System hierarchy (lowest → highest precedence, joined with "\n\n",
 * empty parts skipped): APP_DEFAULT < settings.customInstructions <
 * projectInstructions < conversation.systemInstruction.
 *
 * Token estimate is the documented `Math.ceil(chars / 4)` heuristic (no
 * tokenizer dependency). The system string ALWAYS counts toward the
 * budget and is always included. History is walked newest → oldest.
 *
 * Newest-message guarantee (final-review fix): the newest message with
 * content is ALWAYS included, even if it alone exceeds `budgetTokens`
 * (in the chat route that is the just-sent user turn — dropping it
 * would send the model a prompt with no question). The budget then
 * applies to older fill only. Older fill uses SKIP, not break: a
 * too-large older message is skipped and smaller ones before it may
 * still fit. The result is re-reversed into chronological order.
 * Tool-role messages are skipped entirely; within a message,
 * unsupported block types are skipped per-block.
 */

export const APP_DEFAULT = "You are HIMAL AI, a helpful assistant.";
/** Alias for the default system prompt spelling. */
export const APP_DEFAULT_SYSTEM_PROMPT = APP_DEFAULT;

export function estimateTokens(text: string): number {
	return Math.ceil(text.length / 4);
}

/**
 * Token budget for one model attempt: 75% of its registry
 * `contextWindow` (heuristic consistent with the store/server posture:
 * leaves headroom for the reply + provider-side counting differences).
 * Exported as the testable seam for budget behaviour — callers/tests
 * can size a tiny window instead of seeding a tiny registry model.
 */
export function budgetTokensForContextWindow(contextWindow: number): number {
	if (!Number.isFinite(contextWindow) || contextWindow <= 0) return 0;
	return Math.floor(contextWindow * 0.75);
}

export interface AssembleContextInput {
	conversation: Conversation | null;
	projectInstructions?: string | null;
	messages: Message[];
	settings: Settings | null;
	budgetTokens: number;
}

export interface AssembledMessage {
	role: "system" | "user" | "assistant";
	content: string;
}

export interface AssembledContext {
	system: string;
	messages: AssembledMessage[];
}

function blockToContent(block: ContentBlock): string | null {
	switch (block.type) {
		case "text":
			return block.text;
		case "markdown":
			return block.markdown;
		case "code":
			return "```" + block.language + "\n" + block.code + "```";
		case "table": {
			const lines = [
				block.columns.join(" | "),
				...block.rows.map((row) => row.join(" | ")),
			];
			return lines.join("\n");
		}
		default:
			return null;
	}
}

function messageToContent(message: Message): string {
	const parts: string[] = [];
	for (const block of message.blocks ?? []) {
		const content = blockToContent(block);
		if (content != null) parts.push(content);
	}
	return parts.join("\n");
}

export function assembleContext(input: AssembleContextInput): AssembledContext {
	const parts: Array<string | null | undefined> = [
		APP_DEFAULT,
		input.settings?.customInstructions,
		input.projectInstructions,
		input.conversation?.systemInstruction,
	];
	const system = parts
		.filter((part): part is string => typeof part === "string" && part.length > 0)
		.join("\n\n");

	let cumulative = estimateTokens(system);
	const included: AssembledMessage[] = [];

	const walked = [...input.messages].reverse();
	let newestTaken = false;
	for (const message of walked) {
		if (message.role === "tool") continue;
		const content = messageToContent(message);
		if (!content) continue;
		const cost = estimateTokens(content);
		if (!newestTaken) {
			// Newest-message guarantee (see header): always take the
			// newest content-bearing message regardless of budget.
			newestTaken = true;
			cumulative += cost;
			included.push({ role: message.role, content });
			continue;
		}
		// Older fill: SKIP (not break) messages that do not fit —
		// a smaller message further back may still fit the budget.
		if (cumulative + cost > input.budgetTokens) continue;
		cumulative += cost;
		included.push({ role: message.role, content });
	}

	included.reverse();
	return { system, messages: included };
}
