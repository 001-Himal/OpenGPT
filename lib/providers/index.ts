import { MODEL_REGISTRY, PROVIDERS, type ProviderDef } from "./free-models";
import { createOpenAICompatibleAdapter } from "./openai-compatible";
import { opencodeStubAdapter } from "./opencode-stub";
import type { ModelProfile, ProviderAdapter } from "./types";

/**
 * Provider lookup with SERVER-ENV key resolution (read at call time, never
 * cached at import so tests/rotation see fresh values; keys never leave the
 * server).
 */

export type { ProviderDef };
export { MODEL_REGISTRY, PROVIDERS } from "./free-models";
export { createOpenAICompatibleAdapter } from "./openai-compatible";
export { createOpencodeStubAdapter, opencodeStubAdapter } from "./opencode-stub";
export type {
	ChatMessageInput,
	ChatRequest,
	ChatRequestBody,
	ModelCapabilities,
	ModelProfile,
	ProviderAdapter,
	StreamEvent,
	StreamUsage,
} from "./types";
export { ChatRequestBodySchema } from "./types";

function isConfigured(def: ProviderDef): boolean {
	if (!def.envKey) return false;
	const value = process.env[def.envKey];
	return typeof value === "string" && value.length > 0;
}

export function listProviders(): {
	id: string;
	name: string;
	kind: ProviderDef["kind"];
	configured: boolean;
	/** Env var NAME only (never the value) — safe to send to the client. */
	envKey?: string;
}[] {
	return PROVIDERS.map((def) => ({
		id: def.id,
		name: def.name,
		kind: def.kind,
		configured: isConfigured(def),
		envKey: def.envKey,
	}));
}

/**
 * Resolve an adapter by provider id from server env.
 * Unknown id ⇒ throws `Error("unknown provider")`; the chat route maps
 * that to HTTP 400.
 */
export function getAdapter(providerId: string): ProviderAdapter {
	const def = PROVIDERS.find((p) => p.id === providerId);
	if (!def) throw new Error("unknown provider");
	if (def.kind === "opencode") return opencodeStubAdapter;
	return createOpenAICompatibleAdapter({
		id: def.id,
		baseUrl: def.baseUrl ?? "",
		apiKey: def.envKey ? process.env[def.envKey] : undefined,
	});
}

/**
 * All registry models with runtime selectability:
 * `enabled = providerConfigured && (isFree || paidEnabled)`.
 * Paid entries therefore enable only when the user opted in AND the key is
 * present; nothing enables without a configured key.
 */
export function listAllModels({
	paidEnabled,
}: {
	paidEnabled: boolean;
}): ModelProfile[] {
	const configuredByProvider = new Map(
		PROVIDERS.map((def) => [def.id, isConfigured(def)]),
	);
	return MODEL_REGISTRY.map((model) => ({
		...model,
		enabled:
			(configuredByProvider.get(model.providerId) ?? false) &&
			(model.isFree || paidEnabled),
	}));
}
