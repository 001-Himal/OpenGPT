import type { ProviderKind } from "../../types/index";
import type { ModelProfile } from "./types";

/**
 * Static provider definitions + free-first model registry (Task 4 brief).
 *
 * Provider API keys are SERVER ENV ONLY (never DB, never client): `envKey`
 * names the env var read at call time by lib/providers/index.ts.
 *
 * Model ids are CONFIG, not code: free-tier ids rotate upstream, so verify
 * ids at wiring time in docs/DEPLOY.md (Task 11). The ids below are plausible
 * current `:free` ids chosen at Task 4; refreshing them is a registry edit,
 * not a code change.
 */

export interface ProviderDef {
	id: string;
	name: string;
	kind: ProviderKind;
	baseUrl?: string;
	envKey?: string;
}

export const PROVIDERS: ProviderDef[] = [
	{
		id: "openrouter",
		name: "OpenRouter",
		kind: "openai-compatible",
		baseUrl: "https://openrouter.ai/api/v1",
		envKey: "OPENROUTER_API_KEY",
	},
	{
		id: "deepseek",
		name: "DeepSeek",
		kind: "openai-compatible",
		baseUrl: "https://api.deepseek.com/v1",
		envKey: "DEEPSEEK_API_KEY",
	},
	// Stub in Phase 1: no baseUrl / env key; yields not_configured (see
	// lib/providers/opencode-stub.ts).
	{ id: "opencode", name: "OpenCode", kind: "opencode" },
];

/**
 * Static seed registry. Seed `enabled` is nominal ("listed"): the runtime
 * selectable flag is recomputed by `listAllModels` as
 * `configured && (isFree || paidEnabled)`.
 *
 * DeepSeek-direct models are isFree:false (DeepSeek bills per token even
 * though cheap) so they stay gated behind the user's explicit paid toggle
 * and are NEVER used as an automatic fallback in Phase 1 ($0 posture).
 * Capability flags are set honestly per model (streaming where known;
 * vision only for genuinely multimodal free models).
 */
export const MODEL_REGISTRY: ModelProfile[] = [
	// --- OpenRouter free tier (isFree, seed-enabled) -------------------------
	{
		id: "meta-llama/llama-3.3-70b-instruct:free",
		providerId: "openrouter",
		displayName: "Llama 3.3 70B (free)",
		capabilities: { text: true, streaming: true },
		contextWindow: 131072,
		pricing: { inputPer1M: 0, outputPer1M: 0 },
		isFree: true,
		enabled: true,
	},
	{
		id: "deepseek/deepseek-chat-v3-0324:free",
		providerId: "openrouter",
		displayName: "DeepSeek V3 (free)",
		capabilities: { text: true, streaming: true, toolCalling: true },
		contextWindow: 131072,
		pricing: { inputPer1M: 0, outputPer1M: 0 },
		isFree: true,
		enabled: true,
	},
	{
		id: "google/gemini-2.0-flash-exp:free",
		providerId: "openrouter",
		displayName: "Gemini 2.0 Flash Experimental (free)",
		// Genuinely multimodal free model → vision is honest here.
		capabilities: { text: true, vision: true, streaming: true, toolCalling: true },
		contextWindow: 1048576,
		pricing: { inputPer1M: 0, outputPer1M: 0 },
		isFree: true,
		enabled: true,
	},
	{
		id: "qwen/qwen3-235b-a22b:free",
		providerId: "openrouter",
		displayName: "Qwen3 235B A22B (free)",
		capabilities: { text: true, streaming: true, toolCalling: true },
		contextWindow: 131072,
		pricing: { inputPer1M: 0, outputPer1M: 0 },
		isFree: true,
		enabled: true,
	},

	// --- DeepSeek direct (paid-per-token, key-gated; see note above) -------
	{
		id: "deepseek-chat",
		providerId: "deepseek",
		displayName: "DeepSeek Chat (direct)",
		capabilities: { text: true, streaming: true, toolCalling: true },
		contextWindow: 64000,
		isFree: false,
		enabled: false,
	},
	{
		id: "deepseek-reasoner",
		providerId: "deepseek",
		displayName: "DeepSeek Reasoner (direct)",
		capabilities: { text: true, streaming: true, reasoning: true },
		contextWindow: 64000,
		isFree: false,
		enabled: false,
	},

	// --- OpenRouter paid seeds (explicit opt-in only, seed-disabled) ------
	// Pricing indicative only — verify in docs/DEPLOY.md Task 11.
	{
		id: "anthropic/claude-sonnet-4",
		providerId: "openrouter",
		displayName: "Claude Sonnet 4",
		capabilities: {
			text: true,
			vision: true,
			toolCalling: true,
			structuredOutput: true,
			streaming: true,
		},
		contextWindow: 200000,
		pricing: { inputPer1M: 3, outputPer1M: 15 },
		isFree: false,
		enabled: false,
	},
	{
		id: "openai/gpt-4o-mini",
		providerId: "openrouter",
		displayName: "GPT-4o mini",
		capabilities: {
			text: true,
			vision: true,
			toolCalling: true,
			structuredOutput: true,
			streaming: true,
		},
		contextWindow: 128000,
		pricing: { inputPer1M: 0.15, outputPer1M: 0.6 },
		isFree: false,
		enabled: false,
	},
];
