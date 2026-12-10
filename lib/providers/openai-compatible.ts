import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { streamText } from "ai";

import { MODEL_REGISTRY } from "./free-models";
import type {
	ChatRequest,
	ModelProfile,
	ProviderAdapter,
	StreamEvent,
	StreamUsage,
} from "./types";

/**
 * OpenAI-compatible adapter built on the INSTALLED majors (verified against
 * node_modules types at Task 4):
 *
 * - `ai` 7.1.4: `streamText({ model, messages, instructions, temperature,
 *   abortSignal, maxRetries })` returns a result whose `stream` is an
 *   AsyncIterable of parts: `{type:'text-delta', text}`,
 *   `{type:'finish-step', usage:{inputTokens,outputTokens,totalTokens}}`,
 *   `{type:'error', error}`, `{type:'abort'}`, `{type:'finish',...}`.
 *   Errors that stop the stream may either arrive as an `error` part or be
 *   thrown during iteration — both paths are classified here. `maxRetries:0`
 *   disables SDK-level retries so a 429 surfaces immediately as our single
 *   `rate_limited` event instead of a delayed/duplicated retry sequence.
 * - `@ai-sdk/openai-compatible` 3.0.103: `createOpenAICompatible({ name,
 *   baseURL, apiKey, includeUsage })` returns a callable provider
 *   `provider(modelId)`; `includeUsage:true` sends
 *   `stream_options:{include_usage:true}` so the finish step carries usage.
 *
 * Contract (brief): missing apiKey ⇒ single `not_configured` error event,
 * never throws, never fetches. HTTP 429 ⇒ `rate_limited` (retryable).
 * Other provider errors ⇒ `provider_error` with a FIXED sanitized message
 * (status code only — never the provider body, URL, stack, or API key).
 */

export interface OpenAICompatibleAdapterConfig {
	id: string;
	baseUrl: string;
	apiKey?: string;
}

function findStatusCode(error: unknown): number | undefined {
	let current: unknown = error;
	for (let depth = 0; depth < 8 && current != null; depth += 1) {
		if (typeof current !== "object") break;
		const record = current as Record<string, unknown>;
		const status = record.statusCode;
		if (typeof status === "number") return status;
		// Unwrap AI SDK error chains defensively (RetryError.lastError,
		// standard Error.cause) without depending on class identity.
		current =
			record.cause ?? record.lastError ?? record.error ?? undefined;
		if (current === record) break;
	}
	return undefined;
}

function classifyError(error: unknown): Extract<StreamEvent, { type: "error" }> {
	const statusCode = findStatusCode(error);
	if (statusCode === 429) {
		return {
			type: "error",
			code: "rate_limited",
			message: "Provider rate limited the request. Please retry shortly.",
			retryable: true,
		};
	}
	return {
		type: "error",
		code: "provider_error",
		// Fixed template: no provider body/stack/key can leak through here.
		message:
			statusCode !== undefined
				? `Provider request failed with status ${statusCode}.`
				: "Provider request failed.",
		retryable:
			statusCode !== undefined && statusCode >= 500 ? true : undefined,
	};
}

function mapUsage(usage: {
	inputTokens?: number | undefined;
	outputTokens?: number | undefined;
	totalTokens?: number | undefined;
}): StreamUsage | undefined {
	const mapped: StreamUsage = {};
	if (usage.inputTokens !== undefined) mapped.promptTokens = usage.inputTokens;
	if (usage.outputTokens !== undefined) {
		mapped.completionTokens = usage.outputTokens;
	}
	if (usage.totalTokens !== undefined) mapped.totalTokens = usage.totalTokens;
	return Object.keys(mapped).length > 0 ? mapped : undefined;
}

export function createOpenAICompatibleAdapter(
	config: OpenAICompatibleAdapterConfig,
): ProviderAdapter {
	const { id, baseUrl, apiKey } = config;

	return {
		id,
		kind: "openai-compatible",

		async listModels(): Promise<ModelProfile[]> {
			const configured = Boolean(apiKey);
			return MODEL_REGISTRY.filter((m) => m.providerId === id).map((m) => ({
				...m,
				// Seed `enabled` is nominal; runtime selectability also depends
				// on the user's paid toggle, which only listAllModels knows.
				enabled: configured && m.enabled,
			}));
		},

		async *streamChat(req: ChatRequest): AsyncIterable<StreamEvent> {
			if (!apiKey) {
				yield {
					type: "error",
					code: "not_configured",
					message: `Provider "${id}" is not configured (missing API key).`,
					retryable: false,
				};
				return;
			}

			const provider = createOpenAICompatible({
				name: id,
				baseURL: baseUrl,
				apiKey,
				includeUsage: true,
			});

			// ai v7: system content goes through `instructions` (the
			// `system` option is deprecated; system roles inside `messages`
			// are rejected unless allowSystemInMessages is set).
			const systemParts = req.messages
				.filter((m) => m.role === "system")
				.map((m) => m.content);
			const messages = req.messages
				.filter((m) => m.role !== "system")
				.map((m) => ({ role: m.role, content: m.content }));

			let result: ReturnType<typeof streamText>;
			try {
				result = streamText({
					model: provider(req.modelId),
					messages,
					...(systemParts.length > 0
						? { instructions: systemParts.join("\n\n") }
						: {}),
					temperature: req.temperature,
					abortSignal: req.signal,
					maxRetries: 0,
					// Suppress the SDK's default error logging: raw provider
					// errors can embed response bodies; only our sanitized
					// StreamEvent may leave this adapter (no keys logged).
					onError: () => {},
				});
			} catch (error) {
				if (!req.signal?.aborted) yield classifyError(error);
				return;
			}

			try {
				for await (const part of result.stream) {
					switch (part.type) {
						case "text-delta": {
							if (part.text) yield { type: "text-delta", text: part.text };
							break;
						}
						case "finish-step": {
							const usage = mapUsage(part.usage);
							if (usage) yield { type: "usage", usage };
							break;
						}
						case "error": {
							yield classifyError(part.error);
							return;
						}
						case "abort": {
							// Caller aborted: end silently; the route persists any
							// partial text with stopped semantics.
							return;
						}
						default:
							// text-start/end, reasoning, tool, finish, ping, raw:
							// nothing to forward in Phase 1.
							break;
					}
				}
			} catch (error) {
				if (req.signal?.aborted) return;
				yield classifyError(error);
				return;
			}

			// R5: userMessageId is filled in by the chat route (adapters do
			// not know the persisted row id); the route replaces this empty
			// placeholder and adds assistantMessageId when it persists.
			yield { type: "done", modelId: req.modelId, userMessageId: "" };
		},
	};
}
