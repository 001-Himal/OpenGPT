import { MODEL_REGISTRY } from "./free-models";
import type {
	ChatRequest,
	ModelProfile,
	ProviderAdapter,
	StreamEvent,
	StreamUsage,
	ToolCallItem,
} from "./types";

export interface OpenAICompatibleAdapterConfig {
	id: string;
	baseUrl: string;
	apiKey?: string;
	headers?: Record<string, string>;
}

interface ReasoningDetailItem {
	type?: string;
	text?: string;
	summary?: string;
	content?: string;
}

function classifyStatusError(
	statusCode?: number,
): Extract<StreamEvent, { type: "error" }> {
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
		message:
			statusCode !== undefined
				? `Provider request failed with status ${statusCode}.`
				: "Provider request failed.",
		retryable:
			statusCode !== undefined && statusCode >= 500 ? true : undefined,
	};
}

function mapUsage(usage?: {
	prompt_tokens?: number;
	completion_tokens?: number;
	total_tokens?: number;
}): StreamUsage | undefined {
	if (!usage) return undefined;
	const mapped: StreamUsage = {};
	if (typeof usage.prompt_tokens === "number") {
		mapped.promptTokens = usage.prompt_tokens;
	}
	if (typeof usage.completion_tokens === "number") {
		mapped.completionTokens = usage.completion_tokens;
	}
	if (typeof usage.total_tokens === "number") {
		mapped.totalTokens = usage.total_tokens;
	}
	return Object.keys(mapped).length > 0 ? mapped : undefined;
}

function extractReasoningText(delta?: {
	reasoning_content?: string | null;
	reasoning?: string | null;
	reasoning_details?: ReasoningDetailItem[] | null;
}): string {
	const direct = delta?.reasoning_content ?? delta?.reasoning;
	if (typeof direct === "string" && direct.length > 0) {
		return direct;
	}
	if (Array.isArray(delta?.reasoning_details)) {
		return delta.reasoning_details
			.map((d) => d.text ?? d.content ?? d.summary ?? "")
			.filter(Boolean)
			.join("");
	}
	return "";
}

const THINK_OPEN_TAGS = ["<think>", "<thought>"] as const;
const THINK_CLOSE_TAGS = ["</think>", "</thought>"] as const;

function partialTagPrefixLen(buf: string, tags: readonly string[]): number {
	const lower = buf.toLowerCase();
	for (let keep = Math.min(buf.length, 10); keep >= 1; keep--) {
		const tail = lower.slice(-keep);
		if (tags.some((tag) => tag.startsWith(tail))) {
			return keep;
		}
	}
	return 0;
}

/**
 * Splits streamed content chunks into separate `reasoning-delta` and `text-delta`
 * events whenever a model emits `<think>...</think>` or `<thought>...</thought>` inline.
 */
function createInlineThinkSplitter() {
	let inTag: string | null = null;
	let pending = "";

	const push = (chunk: string): StreamEvent[] => {
		const out: StreamEvent[] = [];
		pending += chunk;

		while (pending.length > 0) {
			if (!inTag) {
				let foundIdx = -1;
				let foundTag = "";
				const lower = pending.toLowerCase();
				for (const t of THINK_OPEN_TAGS) {
					const idx = lower.indexOf(t);
					if (idx !== -1 && (foundIdx === -1 || idx < foundIdx)) {
						foundIdx = idx;
						foundTag = t;
					}
				}
				if (foundIdx !== -1) {
					if (foundIdx > 0) {
						out.push({ type: "text-delta", text: pending.slice(0, foundIdx) });
					}
					pending = pending.slice(foundIdx + foundTag.length);
					inTag = foundTag === "<think>" ? "</think>" : "</thought>";
					continue;
				}
				const hold = partialTagPrefixLen(pending, THINK_OPEN_TAGS);
				const emitLen = pending.length - hold;
				if (emitLen > 0) {
					out.push({ type: "text-delta", text: pending.slice(0, emitLen) });
					pending = pending.slice(emitLen);
				}
				break;
			} else {
				const lower = pending.toLowerCase();
				const closeIdx = lower.indexOf(inTag);
				if (closeIdx !== -1) {
					if (closeIdx > 0) {
						out.push({
							type: "reasoning-delta",
							text: pending.slice(0, closeIdx),
						});
					}
					pending = pending.slice(closeIdx + inTag.length).replace(/^\s*\n?/, "");
					inTag = null;
					continue;
				}
				const hold = partialTagPrefixLen(pending, THINK_CLOSE_TAGS);
				const emitLen = pending.length - hold;
				if (emitLen > 0) {
					out.push({
						type: "reasoning-delta",
						text: pending.slice(0, emitLen),
					});
					pending = pending.slice(emitLen);
				}
				break;
			}
		}

		return out;
	};

	const flush = (): StreamEvent[] => {
		if (!pending) return [];
		const tail = pending;
		pending = "";
		return [
			inTag
				? { type: "reasoning-delta", text: tail }
				: { type: "text-delta", text: tail },
		];
	};

	return { push, flush };
}

export function createOpenAICompatibleAdapter(
	config: OpenAICompatibleAdapterConfig,
): ProviderAdapter {
	const { id, baseUrl, apiKey, headers: extraHeaders } = config;
	const endpoint = `${baseUrl.replace(/\/+$/, "")}/chat/completions`;

	return {
		id,
		kind: "openai-compatible",

		async listModels(): Promise<ModelProfile[]> {
			const configured = Boolean(apiKey);
			return MODEL_REGISTRY.filter((m) => m.providerId === id).map((m) => ({
				...m,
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

			let response: Response;
			try {
				response = await fetch(endpoint, {
					method: "POST",
					headers: {
						"Content-Type": "application/json",
						Authorization: `Bearer ${apiKey}`,
						...extraHeaders,
					},
					body: JSON.stringify({
						model: req.modelId,
						messages: req.messages.map((m) => ({
							role: m.role,
							content: m.content,
							...(m.tool_call_id ? { tool_call_id: m.tool_call_id } : {}),
							...(m.tool_calls ? { tool_calls: m.tool_calls } : {}),
						})),
						...(req.tools && req.tools.length > 0 ? { tools: req.tools } : {}),
						...(req.reasoningEffort
							? { reasoning: { effort: req.reasoningEffort } }
							: {}),
						...(req.temperature !== undefined
							? { temperature: req.temperature }
							: {}),
						stream: true,
						stream_options: { include_usage: true },
					}),
					signal: req.signal,
				});
			} catch {
				if (!req.signal?.aborted) yield classifyStatusError();
				return;
			}

			if (!response.ok || !response.body) {
				yield classifyStatusError(response.status);
				return;
			}

			const reader = response.body.getReader();
			const decoder = new TextDecoder();
			let buffer = "";
			const splitter = createInlineThinkSplitter();
			const toolCallMap = new Map<number, ToolCallItem>();
			let resolvedModelId = req.modelId;
			let emittedResolved = false;

			try {
				while (true) {
					const { value, done } = await reader.read();
					if (done) break;
					buffer += decoder.decode(value, { stream: true });
					const lines = buffer.split(/\r?\n/);
					buffer = lines.pop() ?? "";
					for (const line of lines) {
						const trimmed = line.trim();
						if (!trimmed.startsWith("data:")) continue;
						const payload = trimmed.slice(5).trim();
						if (!payload || payload === "[DONE]") continue;
						let parsed: {
							model?: string;
							choices?: Array<{
								delta?: {
									content?: string | null;
									reasoning_content?: string | null;
									reasoning?: string | null;
									reasoning_details?: ReasoningDetailItem[] | null;
									tool_calls?: Array<{
										index?: number;
										id?: string;
										function?: { name?: string; arguments?: string };
									}>;
								};
							}>;
							usage?: {
								prompt_tokens?: number;
								completion_tokens?: number;
								total_tokens?: number;
							};
						};
						try {
							parsed = JSON.parse(payload) as typeof parsed;
						} catch {
							continue;
						}

						if (
							parsed.model &&
							parsed.model !== req.modelId &&
							!emittedResolved
						) {
							emittedResolved = true;
							resolvedModelId = parsed.model;
							yield { type: "model-resolved", modelId: parsed.model };
						}

						const delta = parsed.choices?.[0]?.delta;
						if (Array.isArray(delta?.tool_calls)) {
							for (const tc of delta.tool_calls) {
								const idx = tc.index ?? 0;
								const prev = toolCallMap.get(idx) ?? {
									id: tc.id || `call_${idx}`,
									name: "",
									arguments: "",
								};
								if (tc.id) prev.id = tc.id;
								if (tc.function?.name) prev.name += tc.function.name;
								if (tc.function?.arguments) prev.arguments += tc.function.arguments;
								toolCallMap.set(idx, prev);
							}
						}
						const reasoning = extractReasoningText(delta);
						if (reasoning) {
							yield { type: "reasoning-delta", text: reasoning };
						}
						if (delta?.content) {
							for (const ev of splitter.push(delta.content)) {
								yield ev;
							}
						}
						const usage = mapUsage(parsed.usage);
						if (usage) yield { type: "usage", usage };
					}
				}
			} catch {
				if (req.signal?.aborted) return;
				yield classifyStatusError();
				return;
			}

			for (const ev of splitter.flush()) {
				yield ev;
			}
			const pendingTools = [...toolCallMap.values()].filter((c) => c.name);
			if (pendingTools.length > 0) {
				yield { type: "tool-calls", calls: pendingTools };
			}
			yield { type: "done", modelId: resolvedModelId, userMessageId: "" };
		},
	};
}
