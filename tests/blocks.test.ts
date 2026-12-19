import { describe, expect, it } from "vitest";

import { computeBalancedBentoSpans } from "../src/lib/bento-layout";
import { parseBlocks, parseBlocksForMessage } from "../src/lib/blocks";

/**
 * Final-review Issue 6: malformed stored blocks must degrade to text
 * and never throw (prd.md §9), at the exact choke point MessageItem
 * uses (`parseBlocksForMessage` → `BlockRenderer`). Render-level
 * proof lives in tests/e2e/chat.spec.ts (malformed-blocks thread);
 * importing the .tsx renderer here is blocked by the Next
 * `jsx: preserve` tsconfig under Vitest.
 */
describe("parseBlocks hardening", () => {
	it("numeric text field falls back to text (no throw)", () => {
		const out = parseBlocks([{ type: "text", text: 42 }]);
		expect(out).toHaveLength(1);
		expect(out[0]?.type).toBe("text");
	});

	it("object code field falls back to text (no throw)", () => {
		const out = parseBlocks([{ type: "code", language: "ts", code: { x: 1 } }]);
		expect(out).toHaveLength(1);
		expect(out[0]?.type).toBe("text");
	});

	it("throwing-getter block degrades to text (no throw)", () => {
		const hostile: Record<string, unknown> = {};
		Object.defineProperty(hostile, "type", {
			enumerable: true,
			get() {
				throw new Error("boom");
			},
		});
		let out: ReturnType<typeof parseBlocks> | undefined;
		expect(() => {
			out = parseBlocks([hostile]);
		}).not.toThrow();
		expect(out).toHaveLength(1);
		expect(out?.[0]?.type).toBe("text");
	});

	it("null / non-array inputs fall back safely (no throw)", () => {
		expect(parseBlocks(null)).toEqual([{ type: "text", text: "" }]);
		expect(parseBlocks(undefined)[0]?.type).toBe("text");
		expect(parseBlocks(42)[0]).toEqual({ type: "text", text: "42" });
		expect(parseBlocks("hello")).toEqual([{ type: "text", text: "hello" }]);
		expect(parseBlocks([])).toEqual([]);
	});

	it("valid blocks pass through position-preserving", () => {
		const out = parseBlocks([
			{ type: "text", text: "hi" },
			{ type: "markdown", markdown: "# T" },
			{ type: "bogus", whatever: 1 },
		]);
		expect(out[0]).toEqual({ type: "text", text: "hi" });
		expect(out[1]).toEqual({ type: "markdown", markdown: "# T" });
		expect(out[2]?.type).toBe("text");
	});

	it("choke point parseBlocksForMessage degrades malformed blocks to all-text (BlockRenderer input)", () => {
		const malformed: unknown[] = [
			{ type: "text", text: 42 },
			{ type: "code", language: "ts", code: { nested: true } },
			null,
			{ type: "table", columns: "not-an-array", rows: [] },
		];
		let safe: ReturnType<typeof parseBlocksForMessage> | undefined;
		expect(() => {
			safe = parseBlocksForMessage(malformed);
		}).not.toThrow();
		expect(safe).toHaveLength(4);
		expect(safe?.every((b) => b.type === "text")).toBe(true);
	});
});

describe("computeBalancedBentoSpans", () => {
	it("fills every 6-column row with zero blank halves or gaps", () => {
		expect(computeBalancedBentoSpans([3])).toEqual([6]);
		expect(computeBalancedBentoSpans([3, 3, 3])).toEqual([3, 3, 6]);
		expect(computeBalancedBentoSpans([2, 2])).toEqual([3, 3]);
		expect(computeBalancedBentoSpans(["auto", "auto", "auto", "auto", "auto"])).toEqual([
			3, 3, 2, 2, 2,
		]);
		expect(computeBalancedBentoSpans([4, 3])).toEqual([6, 6]);
	});
});
