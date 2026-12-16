import type { ProviderKind } from "../../types/index";
import type { ModelProfile } from "./types";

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
		id: "groq",
		name: "Groq (Free Tier)",
		kind: "openai-compatible",
		baseUrl: "https://api.groq.com/openai/v1",
		envKey: "GROQ_API_KEY",
	},
	{
		id: "gemini",
		name: "Google Gemini (Free Tier)",
		kind: "openai-compatible",
		baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
		envKey: "GEMINI_API_KEY",
	},
	{
		id: "nvidia",
		name: "NVIDIA NIM (Free Credits)",
		kind: "openai-compatible",
		baseUrl: "https://integrate.api.nvidia.com/v1",
		envKey: "NVIDIA_API_KEY",
	},
	{
		id: "deepseek",
		name: "DeepSeek",
		kind: "openai-compatible",
		baseUrl: "https://api.deepseek.com/v1",
		envKey: "DEEPSEEK_API_KEY",
	},
	{ id: "opencode", name: "OpenCode", kind: "opencode" },
];

/**
 * Fallback / seed model registry. Live OpenRouter `:free` models are also
 * fetched dynamically in electron/providers.ts so rotating `:free` IDs stay
 * up to date automatically. Paid seeds stay `isFree: false, enabled: false`
 * unless the user explicitly enables paid models in Settings.
 */
export const MODEL_REGISTRY: ModelProfile[] = [
	// --- OpenRouter free tier (isFree, zero cost) -------------------------
	{
		id: "openrouter/free",
		providerId: "openrouter",
		displayName: "OpenRouter Free (Auto Router)",
		capabilities: { text: true, streaming: true, toolCalling: true },
		contextWindow: 200000,
		pricing: { inputPer1M: 0, outputPer1M: 0 },
		isFree: true,
		enabled: true,
	},
	{
		id: "z-ai/glm-5.3:free",
		providerId: "openrouter",
		displayName: "GLM 5.3 (free)",
		capabilities: { text: true, streaming: true, reasoning: true, toolCalling: true },
		contextWindow: 1048576,
		pricing: { inputPer1M: 0, outputPer1M: 0 },
		isFree: true,
		enabled: true,
	},
	{
		id: "nvidia/nemotron-3.5-lightning:free",
		providerId: "openrouter",
		displayName: "Nemotron 3.5 Lightning (free)",
		capabilities: { text: true, streaming: true, reasoning: true, toolCalling: true },
		contextWindow: 1000000,
		pricing: { inputPer1M: 0, outputPer1M: 0 },
		isFree: true,
		enabled: true,
	},
	{
		id: "nvidia/nemotron-3.5-super-vl:free",
		providerId: "openrouter",
		displayName: "Nemotron 3.5 Super VL (free)",
		capabilities: { text: true, vision: true, streaming: true, reasoning: true, toolCalling: true },
		contextWindow: 1000000,
		pricing: { inputPer1M: 0, outputPer1M: 0 },
		isFree: true,
		enabled: true,
	},
	{
		id: "google/gemma-4-31b-it:free",
		providerId: "openrouter",
		displayName: "Gemma 4 31B IT (free)",
		capabilities: { text: true, vision: true, streaming: true, toolCalling: true },
		contextWindow: 262144,
		pricing: { inputPer1M: 0, outputPer1M: 0 },
		isFree: true,
		enabled: true,
	},
	{
		id: "recursive/flint-v1.1:free",
		providerId: "openrouter",
		displayName: "Flint v1.1 (free)",
		capabilities: { text: true, streaming: true, toolCalling: true },
		contextWindow: 262144,
		pricing: { inputPer1M: 0, outputPer1M: 0 },
		isFree: true,
		enabled: true,
	},

	// --- Groq free-tier seeds ---------------------------------------------
	{
		id: "llama-3.3-70b-versatile",
		providerId: "groq",
		displayName: "Llama 3.3 70B Versatile (Groq Free)",
		capabilities: { text: true, streaming: true, toolCalling: true },
		contextWindow: 131072,
		pricing: { inputPer1M: 0, outputPer1M: 0 },
		isFree: true,
		enabled: true,
	},
	{
		id: "qwen/qwen3-32b",
		providerId: "groq",
		displayName: "Qwen3 32B (Groq Free)",
		capabilities: { text: true, streaming: true, reasoning: true, toolCalling: true },
		contextWindow: 131072,
		pricing: { inputPer1M: 0, outputPer1M: 0 },
		isFree: true,
		enabled: true,
	},

	// --- Google Gemini AI Studio free-tier seeds ---------------------------
	{
		id: "gemini-2.5-flash",
		providerId: "gemini",
		displayName: "Gemini 2.5 Flash (Free Tier)",
		capabilities: { text: true, vision: true, streaming: true, reasoning: true, toolCalling: true },
		contextWindow: 1048576,
		pricing: { inputPer1M: 0, outputPer1M: 0 },
		isFree: true,
		enabled: true,
	},

	// --- NVIDIA NIM free developer credits --------------------------------
	{
		id: "deepseek-ai/deepseek-r1",
		providerId: "nvidia",
		displayName: "DeepSeek R1 (NVIDIA NIM)",
		capabilities: { text: true, streaming: true, reasoning: true },
		contextWindow: 131072,
		pricing: { inputPer1M: 0, outputPer1M: 0 },
		isFree: true,
		enabled: true,
	},

	// --- DeepSeek direct (paid-per-token, key-gated) ----------------------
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

	// --- OpenRouter paid seeds (gated behind paidModelsEnabled) ------------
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
