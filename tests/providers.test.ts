import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
	ChatRequestBodySchema,
	type StreamEvent,
} from "../lib/providers/types";
import {
	MODEL_REGISTRY,
	PROVIDERS,
} from "../lib/providers/free-models";
import { createOpenAICompatibleAdapter } from "../lib/providers/openai-compatible";
import {
	getAdapter,
	listAllModels,
	listProviders,
} from "../lib/providers/index";
import { opencodeStubAdapter } from "../lib/providers/opencode-stub";

/**
 * Local mock OpenAI-compatible SSE server (Task 4 brief). Route-level
 * integration (auth+DB+SSE) is e2e Task 8 — here we unit-test the adapter,
 * registry, and the request-validation schema.
 *
 * Mock behavior is keyed by model id:
 * - `mock-rate-limited` → HTTP 429 OpenAI-style error JSON
 * - `mock-server-error` → HTTP 500 error JSON embedding a fake key substring
 *   (adapter output must never leak it)
 * - anything else → SSE chat chunks Hel/lo/␣world, a usage chunk, [DONE]
 */

const FAKE_KEY = "test-openai-key-12345";

let server: Server;
let baseUrl: string;
let hitCount = 0;

function sseChunk(content: string, finishReason: string | null = null): string {
	return `data: ${JSON.stringify({
		id: "chatcmpl-mock",
		object: "chat.completion.chunk",
		created: 1700000000,
		model: "mock-model",
		choices: [
			{ index: 0, delta: { content }, finish_reason: finishReason },
		],
	})}\n\n`;
}

beforeAll(async () => {
	server = createServer((req, res) => {
		if (req.method !== "POST" || !req.url?.endsWith("/chat/completions")) {
			res.writeHead(404, { "content-type": "application/json" });
			res.end(JSON.stringify({ error: { message: "not found" } }));
			return;
		}
		hitCount += 1;
		let body = "";
		req.on("data", (chunk: Buffer) => {
			body += chunk.toString();
		});
		req.on("end", () => {
			let model = "";
			try {
				model = (JSON.parse(body) as { model?: string }).model ?? "";
			} catch {
				model = "";
			}
			if (model === "mock-rate-limited") {
				res.writeHead(429, { "content-type": "application/json" });
				res.end(
					JSON.stringify({
						error: {
							message: "Rate limit reached",
							type: "rate_limit_error",
							code: "rate_limit_exceeded",
						},
					}),
				);
				return;
			}
			if (model === "mock-server-error") {
				res.writeHead(500, { "content-type": "application/json" });
				res.end(
					JSON.stringify({
						error: {
							message: `internal boom for key ${FAKE_KEY}`,
							type: "server_error",
							code: "internal_error",
						},
					}),
				);
				return;
			}
			res.writeHead(200, {
				"content-type": "text/event-stream",
				"cache-control": "no-cache",
				connection: "keep-alive",
			});
			res.write(sseChunk("Hel"));
			res.write(sseChunk("lo"));
			res.write(sseChunk(" world"));
			res.write(sseChunk("", "stop"));
			res.write(
				`data: ${JSON.stringify({
					id: "chatcmpl-mock",
					object: "chat.completion.chunk",
					created: 1700000000,
					model: "mock-model",
					choices: [],
					usage: { prompt_tokens: 11, completion_tokens: 3, total_tokens: 14 },
				})}\n\n`,
			);
			res.write("data: [DONE]\n\n");
			res.end();
		});
	});
	await new Promise<void>((resolve) => {
		server.listen(0, "127.0.0.1", resolve);
	});
	const { port } = server.address() as AddressInfo;
	baseUrl = `http://127.0.0.1:${port}/v1`;
});

afterAll(async () => {
	await new Promise<void>((resolve, reject) => {
		server.close((err) => (err ? reject(err) : resolve()));
	});
});

// Env keys read by listProviders/listAllModels/getAdapter must be controlled
// per test; restore afterwards so other suites/files are unaffected.
const originalEnv: Record<string, string | undefined> = {
	OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
	DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY,
};

beforeEach(() => {
	hitCount = 0;
	delete process.env.OPENROUTER_API_KEY;
	delete process.env.DEEPSEEK_API_KEY;
});

afterAll(() => {
	for (const [key, value] of Object.entries(originalEnv)) {
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	}
});

async function collect(
	adapter: ReturnType<typeof createOpenAICompatibleAdapter>,
	modelId: string,
): Promise<StreamEvent[]> {
	const events: StreamEvent[] = [];
	for await (const ev of adapter.streamChat({
		modelId,
		messages: [{ role: "user", content: "hi" }],
	})) {
		events.push(ev);
	}
	return events;
}

describe("openai-compatible adapter against mock SSE server", () => {
	it("(a) ordered text-deltas concatenate correctly, usage emitted, then done", async () => {
		const adapter = createOpenAICompatibleAdapter({
			id: "openrouter",
			baseUrl,
			apiKey: FAKE_KEY,
		});
		const events = await collect(adapter, "mock-model");

		const text = events
			.filter((e) => e.type === "text-delta")
			.map((e) => (e.type === "text-delta" ? e.text : ""))
			.join("");
		expect(text).toBe("Hello world");

		const usageEvents = events.filter((e) => e.type === "usage");
		expect(usageEvents).toHaveLength(1);
		expect(usageEvents[0]).toMatchObject({
			type: "usage",
			usage: { promptTokens: 11, completionTokens: 3, totalTokens: 14 },
		});

		const last = events[events.length - 1];
		expect(last).toMatchObject({ type: "done", modelId: "mock-model" });
		expect(hitCount).toBe(1);
	}, 15_000);

	it("(b) HTTP 429 yields a single rate_limited retryable error, no throw", async () => {
		const adapter = createOpenAICompatibleAdapter({
			id: "openrouter",
			baseUrl,
			apiKey: FAKE_KEY,
		});
		const events = await collect(adapter, "mock-rate-limited");

		expect(events).toHaveLength(1);
		expect(events[0]).toMatchObject({
			type: "error",
			code: "rate_limited",
			retryable: true,
		});
		const err = events[0];
		if (err?.type === "error") {
			expect(err.message.length).toBeGreaterThan(0);
			expect(err.message).not.toContain(FAKE_KEY);
		}
	}, 15_000);

	it("(c) missing apiKey yields not_configured and performs no fetch", async () => {
		const adapter = createOpenAICompatibleAdapter({
			id: "openrouter",
			baseUrl,
			apiKey: undefined,
		});
		const events = await collect(adapter, "mock-model");

		expect(events).toHaveLength(1);
		expect(events[0]).toMatchObject({
			type: "error",
			code: "not_configured",
		});
		expect(hitCount).toBe(0);
	});

	it("(e) HTTP 500 yields provider_error with a sanitized message (no key leak)", async () => {
		const adapter = createOpenAICompatibleAdapter({
			id: "openrouter",
			baseUrl,
			apiKey: FAKE_KEY,
		});
		const events = await collect(adapter, "mock-server-error");

		expect(events).toHaveLength(1);
		expect(events[0]).toMatchObject({
			type: "error",
			code: "provider_error",
		});
		const err = events[0];
		if (err?.type === "error") {
			expect(err.message).not.toContain(FAKE_KEY);
			expect(err.message).not.toContain("internal boom");
			expect(err.message).not.toContain("\n    at ");
		}
	}, 15_000);
});

describe("free-model registry + listAllModels", () => {
	it("(d) registry seed: free entries present and enabled-capable; paid seeds isFree:false", () => {
		const free = MODEL_REGISTRY.filter((m) => m.isFree);
		expect(free.length).toBeGreaterThanOrEqual(1);
		for (const m of free) {
			expect(m.enabled).toBe(true);
			expect(m.capabilities.text).toBe(true);
		}
		expect(
			MODEL_REGISTRY.some(
				(m) => m.providerId === "openrouter" && !m.isFree,
			),
		).toBe(true);
		for (const m of MODEL_REGISTRY.filter(
			(m) => m.providerId === "openrouter" && !m.isFree,
		)) {
			expect(m.isFree).toBe(false);
			expect(m.enabled).toBe(false);
		}
		// Paid fallback must never exist in P1: no paid seed may be free-enabled.
		expect(MODEL_REGISTRY.filter((m) => !m.isFree).every((m) => !m.enabled)).toBe(
			true,
		);
	});

	it("(d) without env keys, listAllModels never enables anything (paid or free)", () => {
		for (const paidEnabled of [false, true]) {
			const models = listAllModels({ paidEnabled });
			expect(models.length).toBe(MODEL_REGISTRY.length);
			expect(models.every((m) => m.enabled === false)).toBe(true);
		}
		const providers = listProviders();
		expect(providers.find((p) => p.id === "openrouter")?.configured).toBe(false);
		expect(providers.find((p) => p.id === "deepseek")?.configured).toBe(false);
		expect(providers.find((p) => p.id === "opencode")?.configured).toBe(false);
	});

	it("(d) with a fake OpenRouter key, free models enable; paid only when paidEnabled", () => {
		process.env.OPENROUTER_API_KEY = "fake-openrouter-key-for-test";

		const noPaid = listAllModels({ paidEnabled: false });
		const freeNoPaid = noPaid.filter((m) => m.isFree);
		expect(freeNoPaid.length).toBeGreaterThanOrEqual(1);
		expect(freeNoPaid.every((m) => m.enabled === true)).toBe(true);
		// Paid entries (incl. DeepSeek direct, isFree:false) stay disabled.
		expect(noPaid.filter((m) => !m.isFree).every((m) => m.enabled === false)).toBe(
			true,
		);

		const withPaid = listAllModels({ paidEnabled: true });
		expect(
			withPaid
				.filter((m) => m.providerId === "openrouter" && !m.isFree)
				.every((m) => m.enabled === true),
		).toBe(true);
		// DeepSeek not configured (no DEEPSEEK_API_KEY) → still disabled.
		expect(
			withPaid
				.filter((m) => m.providerId === "deepseek")
				.every((m) => m.enabled === false),
		).toBe(true);

		expect(listProviders().find((p) => p.id === "openrouter")?.configured).toBe(true);
	});

	it("PROVIDERS defs match the brief (ids, baseUrls, env keys, opencode stub)", () => {
		const byId = new Map(PROVIDERS.map((p) => [p.id, p]));
		expect(byId.get("openrouter")).toMatchObject({
			kind: "openai-compatible",
			baseUrl: "https://openrouter.ai/api/v1",
			envKey: "OPENROUTER_API_KEY",
		});
		expect(byId.get("deepseek")).toMatchObject({
			kind: "openai-compatible",
			baseUrl: "https://api.deepseek.com/v1",
			envKey: "DEEPSEEK_API_KEY",
		});
		expect(byId.get("opencode")?.kind).toBe("opencode");
		expect(byId.get("opencode")?.baseUrl).toBeUndefined();
		expect(byId.get("opencode")?.envKey).toBeUndefined();
	});
});

describe("opencode stub + getAdapter", () => {
	it("stub listModels is [] and streamChat yields not_configured", async () => {
		expect(opencodeStubAdapter.id).toBe("opencode");
		expect(opencodeStubAdapter.kind).toBe("opencode");
		await expect(opencodeStubAdapter.listModels()).resolves.toEqual([]);
		const events: StreamEvent[] = [];
		for await (const ev of opencodeStubAdapter.streamChat({
			modelId: "anything",
			messages: [{ role: "user", content: "hi" }],
		})) {
			events.push(ev);
		}
		expect(events).toHaveLength(1);
		expect(events[0]).toMatchObject({ type: "error", code: "not_configured" });
	});

	it("getAdapter('opencode') returns the stub; unknown id throws 'unknown provider'", () => {
		expect(getAdapter("opencode").id).toBe("opencode");
		expect(() => getAdapter("no-such-provider")).toThrow(/unknown provider/);
	});
});

describe("ChatRequestBodySchema", () => {
	const valid = {
		conversationId: "11111111-2222-4333-8444-555555555555",
		providerId: "openrouter",
		modelId: "meta-llama/llama-3.3-70b-instruct:free",
		message: "hello",
	};

	it("parses a valid body and defaults allowFallback to false", () => {
		const parsed = ChatRequestBodySchema.parse(valid);
		expect(parsed.allowFallback).toBe(false);
		expect(parsed.message).toBe("hello");
	});

	it("rejects non-uuid conversationId, empty and oversized messages", () => {
		expect(
			ChatRequestBodySchema.safeParse({ ...valid, conversationId: "nope" })
				.success,
		).toBe(false);
		expect(ChatRequestBodySchema.safeParse({ ...valid, message: "" }).success).toBe(
			false,
		);
		expect(
			ChatRequestBodySchema.safeParse({ ...valid, message: "x".repeat(32001) })
				.success,
		).toBe(false);
		expect(
			ChatRequestBodySchema.safeParse({ ...valid, message: "x".repeat(32000) })
				.success,
		).toBe(true);
	});
});
