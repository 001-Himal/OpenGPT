import { describe, expect, it } from "vitest";

import {
	APP_DEFAULT,
	assembleContext,
	budgetTokensForContextWindow,
	estimateTokens,
} from "../src/lib/context/assemble";
import type { Conversation, Message, Settings } from "../src/types/index";

const T0 = 1_700_000_000_000;

function makeConversation(overrides: Partial<Conversation> = {}): Conversation {
	return {
		id: "conv-1",
		userId: "user-1",
		title: "T",
		projectId: null,
		providerId: "openrouter",
		modelId: "m",
		systemInstruction: null,
		archivedAt: null,
		pinned: false,
		messageCount: 0,
		lastMessageAt: null,
		version: 1,
		createdAt: T0,
		updatedAt: T0,
		deletedAt: null,
		...overrides,
	};
}

function makeSettings(overrides: Partial<Settings> = {}): Settings {
	return {
		id: "user-1",
		theme: "system",
		customInstructions: null,
		enterToSend: true,
		defaultProviderId: null,
		defaultModelId: null,
		paidModelsEnabled: false,
		version: 1,
		createdAt: T0,
		updatedAt: T0,
		deletedAt: null,
		...overrides,
	};
}

function makeMessage(overrides: Partial<Message> = {}): Message {
	return {
		id: "msg-1",
		userId: "user-1",
		conversationId: "conv-1",
		role: "user",
		blocks: [{ type: "text", text: "hi" }],
		modelUsed: null,
		usage: null,
		editedFromId: null,
		attachments: null,
		version: 1,
		createdAt: T0,
		updatedAt: T0,
		deletedAt: null,
		...overrides,
	};
}

describe("assembleContext", () => {
	it("hierarchy: system joins APP_DEFAULT < settings < project < conversation in order", () => {
		const result = assembleContext({
			conversation: makeConversation({ systemInstruction: "conv-rules" }),
			projectInstructions: "project-rules",
			messages: [
				makeMessage({ id: "m1", blocks: [{ type: "text", text: "hello" }] }),
			],
			settings: makeSettings({ customInstructions: "user-rules" }),
			budgetTokens: 10_000,
		});
		expect(APP_DEFAULT).toBe("You are OpenGPT, a helpful assistant.");
		expect(result.system).toBe(
			["You are OpenGPT, a helpful assistant.", "user-rules", "project-rules", "conv-rules"].join("\n\n"),
		);
		expect(result.messages).toEqual([{ role: "user", content: "hello" }]);
	});

	it("null/empty parts are skipped; null conversation/settings fall back to APP_DEFAULT only", () => {
		const result = assembleContext({
			conversation: null,
			projectInstructions: "",
			messages: [],
			settings: makeSettings({ customInstructions: null }),
			budgetTokens: 100,
		});
		expect(result.system).toBe("You are OpenGPT, a helpful assistant.");
		expect(result.messages).toEqual([]);
	});

	it("token estimate is ceil(chars/4)", () => {
		expect(estimateTokens("")).toBe(0);
		expect(estimateTokens("abcd")).toBe(1);
		expect(estimateTokens("abcde")).toBe(2);
	});

	it("truncation: system always counted+kept, newest kept within budget, oldest dropped, chronological out", () => {
		const systemTokens = estimateTokens(APP_DEFAULT);
		const msg = (id: string, text: string) =>
			makeMessage({ id, blocks: [{ type: "text", text }] });
		// Each message: 40 chars = 10 tokens. Budget fits system + 2 messages.
		const result = assembleContext({
			conversation: null,
			messages: [
				msg("oldest", "o".repeat(40)),
				msg("middle", "m".repeat(40)),
				msg("newest", "n".repeat(40)),
			],
			settings: null,
			budgetTokens: systemTokens + 20,
		});
		expect(result.system).toBe(APP_DEFAULT);
		expect(result.messages).toEqual([
			{ role: "user", content: "m".repeat(40) },
			{ role: "user", content: "n".repeat(40) },
		]);

		// Budget exactly the system cost: the newest-message guarantee
		// (final-review fix) still keeps the newest message; system present.
		const onlySystem = assembleContext({
			conversation: null,
			messages: [msg("x", "hello world this is a message")],
			settings: null,
			budgetTokens: systemTokens,
		});
		expect(onlySystem.system).toBe(APP_DEFAULT);
		expect(onlySystem.messages).toEqual([
			{ role: "user", content: "hello world this is a message" },
		]);
	});

	it("newest message guaranteed even when it alone exceeds a tiny budget; older too-large fill skipped (skip-not-break)", () => {
		// Tiny budget via the exported seam (75% of a 100-token window).
		const tiny = budgetTokensForContextWindow(100);
		expect(tiny).toBe(75);
		const result = assembleContext({
			conversation: null,
			messages: [
				makeMessage({ id: "small-old", blocks: [{ type: "text", text: "tiny" }] }),
				makeMessage({
					id: "huge-mid",
					blocks: [{ type: "text", text: "m".repeat(4000) }],
				}),
				makeMessage({
					id: "newest",
					role: "user",
					blocks: [{ type: "text", text: "n".repeat(4000) }],
				}),
			],
			settings: null,
			budgetTokens: tiny,
		});
		// Newest took by guarantee; huge-mid skipped (over budget);
		// skip-not-break lets the small older message in only if it
		// fits — cumulative already exceeds tiny, so it is skipped too.
		expect(result.messages).toEqual([
			{ role: "user", content: "n".repeat(4000) },
		]);

		// Skip-not-break proof with room for the small older message:
		// newest (40 chars) + huge mid (skipped) + tiny old (fits).
		const skipProof = assembleContext({
			conversation: null,
			messages: [
				makeMessage({ id: "a-old", blocks: [{ type: "text", text: "old!" }] }),
				makeMessage({
					id: "b-huge",
					blocks: [{ type: "text", text: "h".repeat(4000) }],
				}),
				makeMessage({
					id: "c-new",
					blocks: [{ type: "text", text: "new!" }],
				}),
			],
			settings: null,
			budgetTokens: estimateTokens(APP_DEFAULT) + 10,
		});
		expect(skipProof.messages).toEqual([
			{ role: "user", content: "old!" },
			{ role: "user", content: "new!" },
		]);
	});

	it("budget util is 75% of contextWindow (0 for non-positive)", () => {
		expect(budgetTokensForContextWindow(131072)).toBe(98304);
		expect(budgetTokensForContextWindow(0)).toBe(0);
		expect(budgetTokensForContextWindow(-5)).toBe(0);
	});

	it("code block is fenced with its language; markdown/text pass through", () => {
		const result = assembleContext({
			conversation: null,
			messages: [
				makeMessage({
					id: "code-1",
					role: "assistant",
					blocks: [{ type: "code", language: "ts", code: "const x = 1;" }],
				}),
				makeMessage({
					id: "md-1",
					blocks: [{ type: "markdown", markdown: "# Title" }],
				}),
			],
			settings: null,
			budgetTokens: 10_000,
		});
		expect(result.messages).toEqual([
			{ role: "assistant", content: "```ts\nconst x = 1;```" },
			{ role: "user", content: "# Title" },
		]);
	});

	it("table block renders header + rows as pipe-joined lines", () => {
		const result = assembleContext({
			conversation: null,
			messages: [
				makeMessage({
					blocks: [
						{
							type: "table",
							columns: ["Name", "Age"],
							rows: [
								["Ada", "36"],
								["Bo", "7"],
							],
						},
					],
				}),
			],
			settings: null,
			budgetTokens: 10_000,
		});
		expect(result.messages).toEqual([
			{ role: "user", content: "Name | Age\nAda | 36\nBo | 7" },
		]);
	});

	it("tool-role messages are skipped entirely; unknown block types are skipped per-block", () => {
		const result = assembleContext({
			conversation: null,
			messages: [
				makeMessage({
					id: "tool-1",
					role: "tool",
					blocks: [{ type: "text", text: "tool secret output" }],
				}),
				makeMessage({
					id: "mixed-1",
					blocks: [
						{ type: "image", src: "x.png", alt: "x" },
						{ type: "text", text: "kept" },
					],
				}),
				makeMessage({
					id: "sys-1",
					role: "system",
					blocks: [{ type: "text", text: "sys note" }],
				}),
			],
			settings: null,
			budgetTokens: 10_000,
		});
		expect(result.messages).toEqual([
			{ role: "user", content: "kept" },
			{ role: "system", content: "sys note" },
		]);
	});
});
