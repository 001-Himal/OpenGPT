import type { ModelProfile } from "./providers/types";
import type { ProviderKind } from "../types/index";

/**
 * Browser client for GET /api/models (Task 9): provider list + runtime
 * selectable model registry. `configured` reflects server env presence
 * only; `enabled` already encodes configured && (free || paid opted-in),
 * so the UI must never re-derive selectability from `isFree` alone.
 */

export interface ProviderInfo {
	id: string;
	name: string;
	kind: ProviderKind;
	configured: boolean;
	/** Env var NAME (not the secret value) when the provider uses one. */
	envKey?: string;
}

export interface ModelsResponse {
	providers: ProviderInfo[];
	models: ModelProfile[];
}

export async function fetchModels(): Promise<ModelsResponse> {
	const res = await fetch("/api/models", {
		method: "GET",
		credentials: "same-origin",
		headers: { accept: "application/json" },
	});
	if (!res.ok) {
		throw new Error(`models request failed (${res.status})`);
	}
	const data = (await res.json()) as Partial<ModelsResponse>;
	return {
		providers: Array.isArray(data.providers) ? data.providers : [],
		models: Array.isArray(data.models) ? data.models : [],
	};
}
