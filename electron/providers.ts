import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { MODEL_REGISTRY, PROVIDERS } from "../src/lib/providers/free-models";
import { createOpenAICompatibleAdapter } from "../src/lib/providers/openai-compatible";
import type {
	ChatRequest,
	CustomProviderOverride,
	ModelProfile,
	ProviderKeyOverrides,
	StreamEvent,
} from "../src/lib/providers/types";
import { discoverOpencode, streamOpencodeChat } from "./opencode";

interface OpenRouterCatalogCache {
	expiresAt: number;
	models: ModelProfile[];
}

const OPENROUTER_CACHE_TTL_MS = 10 * 60 * 1000;
let openrouterCache: OpenRouterCatalogCache | null = null;

interface OpenRouterRawModel {
	id?: string;
	name?: string;
	context_length?: number;
	pricing?: { prompt?: string; completion?: string };
	architecture?: {
		modality?: string;
		input_modalities?: string[];
		output_modalities?: string[];
	};
	supported_parameters?: string[];
}

export function parseOpenRouterFreeModels(
	rawList: OpenRouterRawModel[],
	enabled: boolean,
): ModelProfile[] {
	const seen = new Set<string>();
	const out: ModelProfile[] = [
		{
			id: "openrouter/free",
			providerId: "openrouter",
			displayName: "OpenRouter Free (Auto Router)",
			capabilities: { text: true, streaming: true, toolCalling: true },
			contextWindow: 200000,
			pricing: { inputPer1M: 0, outputPer1M: 0 },
			isFree: true,
			enabled,
		},
	];
	seen.add("openrouter/free");

	for (const m of rawList) {
		const id = m.id?.trim();
		if (!id || id.startsWith("~") || seen.has(id)) continue;
		const isZeroPrice =
			String(m.pricing?.prompt ?? "") === "0" &&
			String(m.pricing?.completion ?? "") === "0";
		const isFreeTag = id.endsWith(":free") || id === "openrouter/free";
		if (!isFreeTag && !isZeroPrice) continue;
		// Skip pure image/audio generation endpoints that don't output text chat
		const outputs = m.architecture?.output_modalities;
		if (Array.isArray(outputs) && outputs.length > 0 && !outputs.includes("text")) {
			continue;
		}
		if (id.includes("lyria")) continue;

		seen.add(id);
		const inputs = m.architecture?.input_modalities ?? [];
		const params = m.supported_parameters ?? [];
		const lower = id.toLowerCase();
		const vision =
			inputs.includes("image") ||
			lower.includes("-vl") ||
			lower.includes("vision") ||
			lower.includes("gemma-4") ||
			lower.includes("omni");
		const reasoning =
			params.includes("reasoning") ||
			params.includes("include_reasoning") ||
			lower.includes("r1") ||
			lower.includes("reasoning") ||
			lower.includes("glm-5") ||
			lower.includes("nemotron");
		const rawName = (m.name ?? id).replace(/\s*\(free\)\s*$/i, "").trim();

		out.push({
			id,
			providerId: "openrouter",
			displayName: `${rawName} (free)`,
			capabilities: {
				text: true,
				streaming: true,
				toolCalling: params.length === 0 ? true : params.includes("tools"),
				...(vision ? { vision: true } : {}),
				...(reasoning ? { reasoning: true } : {}),
			},
			contextWindow: m.context_length ?? 128000,
			pricing: { inputPer1M: 0, outputPer1M: 0 },
			isFree: true,
			enabled,
		});
	}
	return out;
}

async function fetchOpenRouterFreeModels(
	enabled: boolean,
	forceRefresh = false,
): Promise<ModelProfile[]> {
	if (!forceRefresh && openrouterCache && openrouterCache.expiresAt > Date.now()) {
		return openrouterCache.models.map((m) => ({ ...m, enabled }));
	}
	try {
		const ctrl = new AbortController();
		const timer = setTimeout(() => ctrl.abort(), 4500);
		try {
			const res = await fetch("https://openrouter.ai/api/v1/models", {
				signal: ctrl.signal,
			});
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const json = (await res.json()) as { data?: OpenRouterRawModel[] };
			const parsed = parseOpenRouterFreeModels(json.data ?? [], enabled);
			if (parsed.length > 1) {
				openrouterCache = {
					expiresAt: Date.now() + OPENROUTER_CACHE_TTL_MS,
					models: parsed,
				};
				return parsed;
			}
		} finally {
			clearTimeout(timer);
		}
	} catch {
		// Fall back silently to static MODEL_REGISTRY OpenRouter seeds when offline
	}
	return MODEL_REGISTRY.filter(
		(m) => m.providerId === "openrouter" && m.isFree,
	).map((m) => ({ ...m, enabled }));
}

export class LocalProviderKeyStore {
	private readonly filePath: string;

	constructor(dataDir: string) {
		mkdirSync(dataDir, { recursive: true });
		this.filePath = join(dataDir, "provider-keys.json");
	}

	read(): ProviderKeyOverrides {
		if (!existsSync(this.filePath)) return {};
		try {
			return JSON.parse(readFileSync(this.filePath, "utf8")) as ProviderKeyOverrides;
		} catch {
			return {};
		}
	}

	setKey(providerId: string, apiKey: string): void {
		const current = this.read();
		const keys = { ...(current.keys ?? {}) };
		if (apiKey.trim()) keys[providerId] = apiKey.trim();
		else delete keys[providerId];
		writeFileSync(
			this.filePath,
			JSON.stringify({ ...current, keys }, null, 2),
			"utf8",
		);
	}

	setCustom(custom: CustomProviderOverride | null): void {
		const current = this.read();
		const next: ProviderKeyOverrides = {
			...(current.keys ? { keys: current.keys } : {}),
			...(custom ? { custom } : {}),
		};
		writeFileSync(this.filePath, JSON.stringify(next, null, 2), "utf8");
	}

	getPublicState(): {
		configuredKeys: string[];
		custom: Omit<CustomProviderOverride, "apiKey"> & { hasApiKey: boolean } | null;
	} {
		const data = this.read();
		return {
			configuredKeys: Object.keys(data.keys ?? {}),
			custom: data.custom
				? {
						name: data.custom.name,
						baseUrl: data.custom.baseUrl,
						modelId: data.custom.modelId,
						displayName: data.custom.displayName,
						hasApiKey: Boolean(data.custom.apiKey),
					}
				: null,
		};
	}
}

export async function listDesktopCatalog(
	keyStore: LocalProviderKeyStore,
	paidEnabled: boolean,
	refreshOpencode = false,
) {
	const overrides = keyStore.read();
	const opencode = await discoverOpencode(refreshOpencode);

	const providers = PROVIDERS.map((p) => {
		if (p.id === "opencode") {
			return {
				id: p.id,
				name: opencode.status.connected
					? `OpenCode (${opencode.status.providers.length} providers)`
					: "OpenCode",
				kind: p.kind,
				configured: opencode.status.connected,
			};
		}
		const hasKey = Boolean(
			overrides.keys?.[p.id]?.trim() || (p.envKey && process.env[p.envKey]),
		);
		return {
			id: p.id,
			name: p.name,
			kind: p.kind,
			configured: hasKey,
			envKey: p.envKey,
		};
	});

	if (overrides.custom) {
		providers.push({
			id: "custom",
			name: overrides.custom.name?.trim() || "Custom endpoint",
			kind: "openai-compatible",
			configured: true,
		});
	}

	const configuredMap = new Map(providers.map((p) => [p.id, p.configured]));
	const openrouterConfigured = configuredMap.get("openrouter") ?? false;
	const liveOpenRouterFree = await fetchOpenRouterFreeModels(
		openrouterConfigured,
		refreshOpencode,
	);

	const seenKeys = new Set<string>();
	const models: ModelProfile[] = [];
	const addModel = (m: ModelProfile) => {
		const k = `${m.providerId}:${m.id}`;
		if (seenKeys.has(k)) return;
		seenKeys.add(k);
		models.push(m);
	};

	for (const m of liveOpenRouterFree) {
		addModel(m);
	}

	for (const m of MODEL_REGISTRY) {
		if (m.providerId === "openrouter" && m.isFree && liveOpenRouterFree.length > 1) {
			continue;
		}
		addModel({
			...m,
			enabled:
				(configuredMap.get(m.providerId) ?? false) && (m.isFree || paidEnabled),
		});
	}

	if (opencode.status.connected) {
		for (const m of opencode.models) {
			addModel({
				...m,
				enabled: true,
			});
		}
	}

	if (overrides.custom) {
		models.push({
			id: overrides.custom.modelId,
			providerId: "custom",
			displayName:
				overrides.custom.displayName?.trim() || overrides.custom.modelId,
			capabilities: { text: true, streaming: true, toolCalling: true },
			contextWindow: 128000,
			isFree: true,
			enabled: true,
		});
	}

	return { providers, models, opencodeStatus: opencode.status };
}

export async function* streamDesktopChat(
	keyStore: LocalProviderKeyStore,
	providerId: string,
	req: ChatRequest,
): AsyncIterable<StreamEvent> {
	if (providerId === "opencode") {
		yield* streamOpencodeChat(req);
		return;
	}

	const overrides = keyStore.read();
	if (providerId === "custom" && overrides.custom) {
		const adapter = createOpenAICompatibleAdapter({
			id: "custom",
			baseUrl: overrides.custom.baseUrl,
			apiKey: overrides.custom.apiKey || "local-no-key",
		});
		yield* adapter.streamChat(req);
		return;
	}

	const def = PROVIDERS.find((p) => p.id === providerId);
	if (!def || !def.baseUrl) {
		yield {
			type: "error",
			code: "not_configured",
			message: `Provider "${providerId}" is not configured.`,
			retryable: false,
		};
		return;
	}

	const apiKey =
		overrides.keys?.[providerId]?.trim() ||
		(def.envKey ? process.env[def.envKey] : undefined);

	const adapter = createOpenAICompatibleAdapter({
		id: def.id,
		baseUrl: def.baseUrl,
		apiKey,
		...(def.id === "openrouter"
			? {
					headers: {
						"HTTP-Referer": "https://opengpt.local",
						"X-Title": "OpenGPT Desktop",
					},
				}
			: {}),
	});
	yield* adapter.streamChat(req);
}
