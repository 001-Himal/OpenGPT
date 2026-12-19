export type BentoColSpan = 2 | 3 | 4 | 6;
export type BentoSpanHint = BentoColSpan | "auto";

const SPAN_CLASS: Record<BentoColSpan, string> = {
	2: "md:col-span-2",
	3: "md:col-span-3",
	4: "md:col-span-4",
	6: "md:col-span-6",
};

export function spanToColClass(span: BentoColSpan): string {
	return SPAN_CLASS[span];
}

function resolveAutoSpan(idx: number, total: number): BentoColSpan {
	if (total <= 1) return 6;
	if (total === 2) return 3;
	if (total === 3) return 2;
	if (total === 4) return idx < 2 ? 3 : idx === 2 ? 2 : 4;
	if (total === 5) return idx < 2 ? 3 : 2; // 3+3 and 2+2+2 = two complete rows!
	const pattern: BentoColSpan[] = [3, 3, 2, 4, 2, 2, 2];
	return pattern[idx % pattern.length]!;
}

function expandRowToSix(row: BentoColSpan[]): BentoColSpan[] {
	const out = [...row];
	let sum = out.reduce((acc, v) => acc + v, 0);
	if (sum >= 6 || out.length === 0) return out;

	if (out.length === 1) {
		return [6];
	}

	// Greedily bump items from right to left across valid spans (2 -> 3 -> 4 -> 6)
	let safety = 12;
	while (sum < 6 && safety-- > 0) {
		let changed = false;
		for (let i = out.length - 1; i >= 0 && sum < 6; i--) {
			const cur = out[i]!;
			const next: BentoColSpan | null =
				cur === 2 ? 3 : cur === 3 ? 4 : cur === 4 && 6 - cur <= 6 - sum ? 6 : null;
			if (next !== null && sum - cur + next <= 6) {
				sum = sum - cur + next;
				out[i] = next;
				changed = true;
			}
		}
		if (!changed) break;
	}

	// Fallback if e.g. [4] couldn't reach 6 by bumping 1
	if (sum < 6) {
		const diff = 6 - sum;
		const last = out[out.length - 1]!;
		const candidate = last + diff;
		if (candidate === 3 || candidate === 4 || candidate === 6) {
			out[out.length - 1] = candidate;
		} else {
			// Equalize row cleanly to sum to 6
			if (out.length === 2) return [3, 3];
			if (out.length === 3) return [2, 2, 2];
		}
	}
	return out;
}

/**
 * Packs requested 6-column Bento spans into full rows and automatically expands
 * any partial/trailing row so EVERY row sums to 6 columns with zero blank gaps.
 */
export function computeBalancedBentoSpans(
	hints: BentoSpanHint[],
): BentoColSpan[] {
	const total = hints.length;
	if (total === 0) return [];

	const resolved: BentoColSpan[] = hints.map((h, idx) =>
		h === "auto" ? resolveAutoSpan(idx, total) : h,
	);

	const result: BentoColSpan[] = [];
	let currentRow: BentoColSpan[] = [];
	let currentSum = 0;

	for (const span of resolved) {
		if (currentSum + span > 6 && currentRow.length > 0) {
			result.push(...expandRowToSix(currentRow));
			currentRow = [span];
			currentSum = span;
		} else {
			currentRow.push(span);
			currentSum += span;
			if (currentSum === 6) {
				result.push(...currentRow);
				currentRow = [];
				currentSum = 0;
			}
		}
	}

	if (currentRow.length > 0) {
		result.push(...expandRowToSix(currentRow));
	}

	return result;
}
