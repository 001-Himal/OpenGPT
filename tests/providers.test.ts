import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
	parseOpencodeModelsOutput,
	parseOpencodeProviderList,
} from "../electron/opencode";
import {
	LocalProviderKeyStore,
	parseOpenRouterFreeModels,
	streamDesktopChat,
} from "../electron/providers";

const tempDirs: string[] = [];

function createTempDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "himal-providers-test-"));
	tempDirs.push(dir);
	return dir;
}

afterEach(() => {
	vi.restoreAllMocks();
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop()!;
		rmSync(dir, { recursive: true, force: true });
	}
});

describe("LocalProviderKeyStore", () => {
	it("persists provider keys and redacts raw secrets in public state", () => {
		const dir = createTempDir();
		const store = new LocalProviderKeyStore(dir);

		expect(store.getPublicState()).toEqual({
			configuredKeys: [],
			custom: null,
		});

		store.setKey("openrouter", "sk-or-secret-123");
		store.setKey("deepseek", "   ");
		store.setCustom({
			name: "Local Ollama",
			baseUrl: "http://127.0.0.1:11434/v1",
			modelId: "llama3.3",
			apiKey: "local-secret",
			displayName: "Llama 3.3 Local",
		});

		const pub = store.getPublicState();
		expect(pub.configuredKeys).toEqual(["openrouter"]);
		expect(pub.custom).toEqual({
			name: "Local Ollama",
			baseUrl: "http://127.0.0.1:11434/v1",
			modelId: "llama3.3",
			displayName: "Llama 3.3 Local",
			hasApiKey: true,
		});
		expect(JSON.stringify(pub)).not.toContain("sk-or-secret-123");
		expect(JSON.stringify(pub)).not.toContain("local-secret");

		store.setKey("openrouter", "");
		store.setCustom(null);
		expect(store.getPublicState()).toEqual({
			configuredKeys: [],
			custom: null,
		});
	});
});

describe("OpenCode CLI parsers", () => {
	it("parses BOM-prefixed provider.list JSON and extracts credentials cleanly", () => {
		const raw = `\uFEFF${JSON.stringify({
			data: [
				{
					id: "9router",
					name: "9router",
					activation: "enabled",
					package: "aisdk:@ai-sdk/openai-compatible",
					settings: {
						baseURL: "http://127.0.0.1:20128/v1",
						apiKey: "secret-key",
					},
				},
				{
					id: "huggingface",
					name: "Hugging Face",
					activation: "auto",
				},
			],
		})}`;

		const parsed = parseOpencodeProviderList(raw);
		expect(parsed.providers).toEqual([
			{ id: "9router", name: "9router", activation: "enabled" },
			{ id: "huggingface", name: "Hugging Face", activation: "auto" },
		]);
		expect(parsed.credentials.get("9router")).toEqual({
			baseURL: "http://127.0.0.1:20128/v1",
			apiKey: "secret-key",
			pkg: "aisdk:@ai-sdk/openai-compatible",
		});
		expect(parsed.credentials.has("huggingface")).toBe(false);
	});

	it("parses opencode models list, deduplicates, filters embeddings, and infers capabilities", () => {
		const raw = [
			"\uFEFFhuggingface/deepseek-ai/DeepSeek-R1-0528",
			"huggingface/deepseek-ai/DeepSeek-R1-0528",
			"openai/text-embedding-3-small",
			"ollama/gemma3:4b",
			"opencode/gpt-5-mini-free",
			"invalid-line-without-slash",
		].join("\n");

		const models = parseOpencodeModelsOutput(raw);
		expect(models.map((m) => m.id)).toEqual([
			"huggingface/deepseek-ai/DeepSeek-R1-0528",
			"ollama/gemma3:4b",
			"opencode/gpt-5-mini-free",
		]);
		expect(models[0].capabilities.reasoning).toBe(true);
		expect(models[1].isFree).toBe(true);
		expect(models[2].isFree).toBe(true);
		expect(models[2].capabilities.vision).toBe(true);
		expect(models[2].displayName).toBe("gpt-5-mini (opencode)");
	});
});

describe("streamDesktopChat", () => {
	it("yields not_configured for unconfigured provider and streams custom SSE response", async () => {
		const dir = createTempDir();
		const store = new LocalProviderKeyStore(dir);

		const errEvents = [];
		for await (const ev of streamDesktopChat(store, "unknown-provider", {
			modelId: "none",
			messages: [{ role: "user", content: "hi" }],
		})) {
			errEvents.push(ev);
		}
		expect(errEvents).toEqual([
			{
				type: "error",
				code: "not_configured",
				message: 'Provider "unknown-provider" is not configured.',
				retryable: false,
			},
		]);

		store.setCustom({
			name: "Local Mock",
			baseUrl: "http://127.0.0.1:19999/v1",
			modelId: "mock-model",
			apiKey: "mock-key",
		});

		const sseChunks = [
			'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n',
			'data: {"choices":[{"delta":{"content":" desktop"}}]}\n\n',
			'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":5,"completion_tokens":2,"total_tokens":7}}\n\n',
			"data: [DONE]\n\n",
		];

		const encoder = new TextEncoder();
		const stream = new ReadableStream({
			start(controller) {
				for (const chunk of sseChunks) {
					controller.enqueue(encoder.encode(chunk));
				}
				controller.close();
			},
		});

		const fetchSpy = vi
			.spyOn(globalThis, "fetch")
			.mockResolvedValueOnce(
				new Response(stream, {
					status: 200,
					headers: { "Content-Type": "text/event-stream" },
				}),
			);

		const events = [];
		for await (const ev of streamDesktopChat(store, "custom", {
			modelId: "mock-model",
			messages: [{ role: "user", content: "hi" }],
		})) {
			events.push(ev);
		}

		expect(fetchSpy).toHaveBeenCalledTimes(1);
		expect(events).toEqual([
			{ type: "text-delta", text: "Hello" },
			{ type: "text-delta", text: " desktop" },
			{
				type: "usage",
				usage: { promptTokens: 5, completionTokens: 2, totalTokens: 7 },
			},
			{
				type: "done",
				modelId: "mock-model",
				userMessageId: "",
				finishReason: "stop",
			},
		]);
	});
});

describe("parseOpenRouterFreeModels", () => {
	it("includes only free text-capable models and filters paid, audio, and tilde aliases", () => {
		const models = parseOpenRouterFreeModels(
			[
				{
					id: "z-ai/glm-5.3:free",
					name: "GLM 5.3 (free)",
					context_length: 1048576,
					pricing: { prompt: "0", completion: "0" },
					architecture: { input_modalities: ["text"], output_modalities: ["text"] },
					supported_parameters: ["reasoning", "tools"],
				},
				{
					id: "nvidia/nemotron-3.5-super-vl:free",
					name: "Nemotron Super VL",
					context_length: 1000000,
					pricing: { prompt: "0", completion: "0" },
					architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] },
				},
				{
					id: "openai/gpt-4o",
					name: "GPT-4o",
					pricing: { prompt: "0.0000025", completion: "0.00001" },
				},
				{
					id: "google/lyria-3-pro-preview",
					name: "Lyria 3",
					pricing: { prompt: "0", completion: "0" },
				},
				{
					id: "~z-ai/glm-latest:free",
					name: "Tilde alias",
					pricing: { prompt: "0", completion: "0" },
				},
			],
			true,
		);

		expect(models.map((m) => m.id)).toEqual([
			"openrouter/free",
			"z-ai/glm-5.3:free",
			"nvidia/nemotron-3.5-super-vl:free",
		]);
		expect(models.every((m) => m.isFree && m.enabled)).toBe(true);
		expect(models[1].capabilities.reasoning).toBe(true);
		expect(models[2].capabilities.vision).toBe(true);
	});

	it("separates structured reasoning_details and split inline <think> tags into reasoning-delta", async () => {
		const dir = createTempDir();
		const store = new LocalProviderKeyStore(dir);
		store.setCustom({
			name: "Reasoning Mock",
			baseUrl: "http://127.0.0.1:19999/v1",
			modelId: "reasoner",
			apiKey: "mock-key",
		});

		const sseChunks = [
			'data: {"choices":[{"delta":{"reasoning_details":[{"type":"reasoning.text","text":"Checking "}],"reasoning":"steps"}}]}\n\n',
			'data: {"choices":[{"delta":{"content":"<thi"}}]}\n\n',
			'data: {"choices":[{"delta":{"content":"nk>plan</thi"}}]}\n\n',
			'data: {"choices":[{"delta":{"content":"nk>Final answer"}}]}\n\n',
			"data: [DONE]\n\n",
		];

		const encoder = new TextEncoder();
		const stream = new ReadableStream({
			start(controller) {
				for (const chunk of sseChunks) controller.enqueue(encoder.encode(chunk));
				controller.close();
			},
		});

		vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
			new Response(stream, {
				status: 200,
				headers: { "Content-Type": "text/event-stream" },
			}),
		);

		const events = [];
		for await (const ev of streamDesktopChat(store, "custom", {
			modelId: "reasoner",
			messages: [{ role: "user", content: "test" }],
		})) {
			events.push(ev);
		}

		const reasoning = events
			.filter((e) => e.type === "reasoning-delta")
			.map((e) => (e.type === "reasoning-delta" ? e.text : ""))
			.join("");
		const text = events
			.filter((e) => e.type === "text-delta")
			.map((e) => (e.type === "text-delta" ? e.text : ""))
			.join("");

		expect(reasoning).toBe("stepsplan");
		expect(text).toBe("Final answer");
	});
});
