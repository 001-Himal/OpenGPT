import { z } from "zod";

import type { ProviderKind } from "../../types/index";

/**
 * Provider abstraction contracts (Task 4 brief — normative for Tasks 6/8/9).
 *
 * Adapters are provider-independent: they consume `ChatRequest` and yield
 * `StreamEvent`s. They never throw for provider/config failures — failures
 * are yielded as `{ type: "error", ... }` events with stable codes
 * (`not_configured`, `rate_limited`, `provider_error`) so the chat route can
 * render banners and apply the opt-in free-model fallback uniformly.
 */

export interface ModelCapabilities {
	text: true;
	vision?: boolean;
	toolCalling?: boolean;
	structuredOutput?: boolean;
	reasoning?: boolean;
	streaming?: boolean;
}

/**
 * One selectable model. `enabled` means "selectable now" (see
 * `listAllModels` in lib/providers/index.ts): configured provider AND
 * (free OR paid explicitly enabled by the user).
 */
export interface ModelProfile {
	id: string;
	providerId: string;
	displayName: string;
	capabilities: ModelCapabilities;
	contextWindow: number;
	pricing?: { inputPer1M?: number; outputPer1M?: number };
	isFree: boolean;
	enabled: boolean;
}

export interface ToolDefinition {
	type: "function";
	function: {
		name: string;
		description: string;
		parameters: Record<string, unknown>;
	};
}

export interface ToolCallItem {
	id: string;
	name: string;
	arguments: string;
}

export type ChatContentPart =
	| { type: "text"; text: string }
	| { type: "image_url"; image_url: { url: string } };

export interface ChatMessageInput {
	role: "system" | "user" | "assistant" | "tool";
	content: string | ChatContentPart[];
	tool_call_id?: string;
	tool_calls?: Array<{
		id: string;
		type: "function";
		function: { name: string; arguments: string };
	}>;
}

export interface ChatRequest {
	modelId: string;
	messages: ChatMessageInput[];
	tools?: ToolDefinition[];
	signal?: AbortSignal;
	temperature?: number;
	reasoningEffort?: "high" | "medium" | "low" | "none";
}

export interface StreamUsage {
	promptTokens?: number;
	completionTokens?: number;
	totalTokens?: number;
}

export interface StreamStepSource {
	title: string;
	url: string;
}

export interface StreamStep {
	id: string;
	kind: "thinking" | "search" | "fetch" | "tool" | "generating";
	label: string;
	detail?: string;
	status: "running" | "done" | "error";
	sources?: StreamStepSource[];
	durationMs?: number;
}

export type StreamEvent =
	| { type: "text-delta"; text: string }
	| { type: "reasoning-delta"; text: string }
	| { type: "model-resolved"; modelId: string }
	| { type: "step"; step: StreamStep }
	| { type: "tool-calls"; calls: ToolCallItem[] }
	| { type: "usage"; usage: StreamUsage }
	| {
			type: "error";
			code: string;
			message: string;
			retryable?: boolean;
			retryAfterMs?: number;
			quotaExhausted?: boolean;
	  }
	| {
			type: "done";
			usage?: StreamUsage;
			modelId: string;
			finishReason?: string;
			fallbackFrom?: string;
			/** R5 (Task 6): id of the persisted user row for this turn. */
			userMessageId: string;
			/** R5 (Task 6): set when the assistant row was persisted. */
			assistantMessageId?: string;
	  };

export interface ProviderAdapter {
	id: string;
	kind: ProviderKind;
	listModels(): Promise<ModelProfile[]>;
	streamChat(req: ChatRequest): AsyncIterable<StreamEvent>;
}

/**
 * One user-defined OpenAI-compatible endpoint (localhost mode): any
 * service exposing `/chat/completions` (OpenRouter-compatible gateways,
 * Groq, a local Ollama/LM Studio server, …). The API key is optional so
 * keyless local servers work.
 */
export interface CustomProviderOverride {
	name?: string;
	baseUrl: string;
	apiKey?: string;
	modelId: string;
	displayName?: string;
}

/**
 * API keys supplied by the browser for this request only (localhost mode:
 * the user pastes keys into Settings; they live in `localStorage` and are
 * sent per-request in the `x-local-provider-keys` header — never stored
 * server-side). Server env vars remain a fallback when no override given.
 */
export interface ProviderKeyOverrides {
	/** Built-in provider id -> API key, e.g. `{ openrouter: "sk-or-…" }`. */
	keys?: Record<string, string>;
	/** Optional single custom OpenAI-compatible provider (`id: "custom"`). */
	custom?: CustomProviderOverride;
}

/** Header carrying the JSON-encoded `ProviderKeyOverrides`. */
export const PROVIDER_KEYS_HEADER = "x-local-provider-keys";

/**
 * POST /api/chat request body (brief-exact shape). Exported here (not from
 * the route file) because Next.js route files restrict their exports.
 * NEVER trust a userId from the body — identity comes from the session.
 */
export const ChatRequestBodySchema = z.object({
	conversationId: z.string().uuid(),
	providerId: z.string().min(1),
	modelId: z.string().min(1),
	message: z.string().min(1).max(32000),
	allowFallback: z.boolean().default(false),
	/** R5 (Task 6): client-generated user-message id for idempotent reuse. */
	clientMessageId: z.string().uuid().optional(),
});

export type ChatRequestBody = z.infer<typeof ChatRequestBodySchema>;
