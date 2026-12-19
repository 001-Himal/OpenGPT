import { describe, expect, it } from "vitest";
import {
	decideEmptyBodyAction,
	MAX_ROUND_REASONING_CHARS,
	MAX_TOOL_RESULT_CHARS,
	shouldAbortRunawayReasoning,
	truncateToolResultJson,
} from "../electron/stream-recovery";

describe("stream-recovery", () => {
	it("truncates oversized tool JSON cleanly while staying valid JSON", () => {
		const big = JSON.stringify({ data: "x".repeat(MAX_TOOL_RESULT_CHARS + 3000) });
		const trimmed = truncateToolResultJson(big);
		expect(trimmed.length).toBeLessThanOrEqual(MAX_TOOL_RESULT_CHARS);
		const parsed = JSON.parse(trimmed) as { truncated?: boolean; excerpt?: string };
		expect(parsed.truncated).toBe(true);
		expect(typeof parsed.excerpt).toBe("string");
	});

	it("triggers synthesis on preamble-only blank post-tool round", () => {
		expect(
			decideEmptyBodyAction({
				aborted: false,
				terminalErrorEmitted: false,
				roundToolCallsCount: 0,
				accumulatedBody: "I'll research the major 2026 AI releases...",
				roundBody: "",
				afterToolRound: true,
				roundReasoning: "",
				synthesisAttemptsOnModel: 0,
				canAutoSwitch: true,
				hasMoreFallbacks: true,
			}),
		).toBe("synthesize");
	});

	it("aborts runaway reasoning only when no body or tool calls exist", () => {
		expect(
			shouldAbortRunawayReasoning({
				roundReasoningChars: MAX_ROUND_REASONING_CHARS,
				roundHadBody: false,
				roundToolCallsCount: 0,
			}),
		).toBe(true);

		expect(
			shouldAbortRunawayReasoning({
				roundReasoningChars: MAX_ROUND_REASONING_CHARS + 5000,
				roundHadBody: true,
				roundToolCallsCount: 0,
			}),
		).toBe(false);

		expect(
			shouldAbortRunawayReasoning({
				roundReasoningChars: MAX_ROUND_REASONING_CHARS + 5000,
				roundHadBody: false,
				roundToolCallsCount: 1,
			}),
		).toBe(false);
	});

	it("requests a synthesis pass after reasoning-only round", () => {
		expect(
			decideEmptyBodyAction({
				aborted: false,
				terminalErrorEmitted: false,
				roundToolCallsCount: 0,
				accumulatedBody: "",
				roundReasoning: "Let me run web searches.",
				synthesisAttemptsOnModel: 0,
				canAutoSwitch: true,
				hasMoreFallbacks: true,
			}),
		).toBe("synthesize");
	});

	it("switches model if synthesis still produces no answer and auto-router is on", () => {
		expect(
			decideEmptyBodyAction({
				aborted: false,
				terminalErrorEmitted: false,
				roundToolCallsCount: 0,
				accumulatedBody: "   ",
				roundReasoning: "Still thinking...",
				synthesisAttemptsOnModel: 1,
				canAutoSwitch: true,
				hasMoreFallbacks: true,
			}),
		).toBe("switch_model");
	});

	it("errors cleanly when synthesis fails and auto-router is off", () => {
		expect(
			decideEmptyBodyAction({
				aborted: false,
				terminalErrorEmitted: false,
				roundToolCallsCount: 0,
				accumulatedBody: "",
				roundReasoning: "Thinking forever...",
				synthesisAttemptsOnModel: 1,
				canAutoSwitch: false,
				hasMoreFallbacks: true,
			}),
		).toBe("error");
	});

	it("does nothing when final body text or tool calls exist", () => {
		expect(
			decideEmptyBodyAction({
				aborted: false,
				terminalErrorEmitted: false,
				roundToolCallsCount: 0,
				accumulatedBody: "Here is the comparison.",
				roundReasoning: "I checked both models.",
				synthesisAttemptsOnModel: 0,
				canAutoSwitch: true,
				hasMoreFallbacks: true,
			}),
		).toBe("none");

		expect(
			decideEmptyBodyAction({
				aborted: false,
				terminalErrorEmitted: false,
				roundToolCallsCount: 2,
				accumulatedBody: "",
				roundReasoning: "Calling search tools.",
				synthesisAttemptsOnModel: 0,
				canAutoSwitch: true,
				hasMoreFallbacks: true,
			}),
		).toBe("none");
	});
});
