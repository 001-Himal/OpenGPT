import type { ProviderAdapter } from "./types";

/**
 * Phase 1 stub for the `opencode` provider: no models, every chat yields a
 * single `not_configured` error event (never throws). Replaced by a real
 * adapter in a later phase without touching route contracts.
 */
export function createOpencodeStubAdapter(): ProviderAdapter {
	return {
		id: "opencode",
		kind: "opencode",

		async listModels() {
			return [];
		},

		async *streamChat() {
			yield {
				type: "error",
				code: "not_configured",
				message: 'Provider "opencode" is not configured in Phase 1.',
				retryable: false,
			};
		},
	};
}

export const opencodeStubAdapter: ProviderAdapter = createOpencodeStubAdapter();
