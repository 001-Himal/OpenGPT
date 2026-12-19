export const MAX_ROUND_REASONING_CHARS = 14_000;
export const MAX_THINK_OFF_REASONING_CHARS = 3_500;
export const MAX_SYNTHESIS_ON_MODEL = 1;
export const HARD_MAX_TOOL_ROUNDS = 8;
export const MAX_TOTAL_TOOL_CALLS = 10;
export const MAX_TOOL_CALLS_PER_ROUND = 4;
export const MAX_TOOL_RESULT_CHARS = 4_500;

export const SYNTHESIS_NUDGE_TEXT =
	"You have finished your internal reasoning and tool calls. Output ONLY the final helpful user-facing answer directly now using the tool results gathered above. Do NOT repeat an intro plan or write internal monologue.";

export type EmptyBodyRecoveryAction =
	| "none"
	| "synthesize"
	| "switch_model"
	| "error";

export function truncateToolResultJson(
	rawJson: string,
	maxChars = MAX_TOOL_RESULT_CHARS,
): string {
	if (rawJson.length <= maxChars) return rawJson;
	const headLimit = Math.max(200, maxChars - 160);
	return JSON.stringify({
		truncated: true,
		originalLength: rawJson.length,
		excerpt: rawJson.slice(0, headLimit),
		note: "Result trimmed to keep context healthy. Synthesize from the key facts above.",
	});
}

export function shouldAbortRunawayReasoning(opts: {
	roundReasoningChars: number;
	roundHadBody: boolean;
	roundToolCallsCount: number;
	maxChars?: number;
}): boolean {
	const limit = opts.maxChars ?? MAX_ROUND_REASONING_CHARS;
	if (opts.roundHadBody || opts.roundToolCallsCount > 0) return false;
	return opts.roundReasoningChars >= limit;
}

/**
 * Decides what to do when a stream round ends without emitting final visible body text
 * or tool calls — including both reasoning-only turns AND preamble-only post-tool turns
 * (where round 0 wrote "I'll research..." and a later synthesis round emitted zero text).
 */
export function decideEmptyBodyAction(opts: {
	aborted: boolean;
	terminalErrorEmitted: boolean;
	roundToolCallsCount: number;
	accumulatedBody: string;
	roundBody?: string;
	afterToolRound?: boolean;
	roundReasoning: string;
	finishReason?: string;
	runawayReasoning?: boolean;
	synthesisAttemptsOnModel: number;
	maxSynthesisOnModel?: number;
	canAutoSwitch: boolean;
	hasMoreFallbacks: boolean;
}): EmptyBodyRecoveryAction {
	if (opts.aborted || opts.terminalErrorEmitted) return "none";
	if (opts.roundToolCallsCount > 0) return "none";

	const effectiveBody = opts.afterToolRound
		? (opts.roundBody ?? "")
		: opts.accumulatedBody;
	if (effectiveBody.trim().length > 0) return "none";

	const hadReasoning =
		opts.roundReasoning.trim().length > 0 || Boolean(opts.runawayReasoning);
	const needsRecovery =
		hadReasoning || opts.finishReason === "length" || Boolean(opts.afterToolRound);
	if (!needsRecovery) return "none";

	const maxSynth = opts.maxSynthesisOnModel ?? MAX_SYNTHESIS_ON_MODEL;
	if (opts.synthesisAttemptsOnModel < maxSynth) {
		return "synthesize";
	}
	if (opts.canAutoSwitch && opts.hasMoreFallbacks) {
		return "switch_model";
	}
	return "error";
}
