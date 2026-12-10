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

export interface ChatMessageInput {
	role: "system" | "user" | "assistant";
	content: string;
}

export interface ChatRequest {
	modelId: string;
	messages: ChatMessageInput[];
	signal?: AbortSignal;
	temperature?: number;
}

export interface StreamUsage {
	promptTokens?: number;
	completionTokens?: number;
	totalTokens?: number;
}

export type StreamEvent =
	| { type: "text-delta"; text: string }
	| { type: "usage"; usage: StreamUsage }
	| {
			type: "error";
			code: string;
			message: string;
			retryable?: boolean;
	  }
	| {
			type: "done";
			usage?: StreamUsage;
			modelId: string;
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
