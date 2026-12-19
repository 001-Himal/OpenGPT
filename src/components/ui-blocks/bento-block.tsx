"use client";

import {
	computeBalancedBentoSpans,
	spanToColClass,
	type BentoSpanHint,
} from "@/lib/bento-layout";
import { cn } from "@/lib/utils";

type BentoTone =
	| "amber"
	| "sky"
	| "emerald"
	| "violet"
	| "cyan"
	| "indigo"
	| "slate";

const TONE_ROTATION: BentoTone[] = [
	"amber",
	"sky",
	"emerald",
	"violet",
	"cyan",
	"indigo",
];

const TONE_CLASSES: Record<
	BentoTone,
	{ border: string; bg: string; badge: string; dot: string; numPill: string }
> = {
	amber: {
		border: "border-amber-200/85 dark:border-amber-200/20",
		bg: "bg-amber-50/75 dark:bg-amber-200/[0.06]",
		badge:
			"bg-amber-100/90 text-amber-800 dark:bg-amber-300/15 dark:text-amber-200",
		dot: "bg-amber-400",
		numPill:
			"bg-amber-100 text-amber-800 dark:bg-amber-300/20 dark:text-amber-200",
	},
	sky: {
		border: "border-sky-200/85 dark:border-sky-300/20",
		bg: "bg-sky-50/75 dark:bg-sky-300/[0.06]",
		badge: "bg-sky-100/90 text-sky-800 dark:bg-sky-300/15 dark:text-sky-200",
		dot: "bg-sky-400",
		numPill: "bg-sky-100 text-sky-800 dark:bg-sky-300/20 dark:text-sky-200",
	},
	emerald: {
		border: "border-emerald-200/85 dark:border-emerald-300/20",
		bg: "bg-emerald-50/75 dark:bg-emerald-300/[0.06]",
		badge:
			"bg-emerald-100/90 text-emerald-800 dark:bg-emerald-300/15 dark:text-emerald-200",
		dot: "bg-emerald-400",
		numPill:
			"bg-emerald-100 text-emerald-800 dark:bg-emerald-300/20 dark:text-emerald-200",
	},
	violet: {
		border: "border-violet-200/85 dark:border-violet-300/20",
		bg: "bg-violet-50/75 dark:bg-violet-300/[0.06]",
		badge:
			"bg-violet-100/90 text-violet-800 dark:bg-violet-300/15 dark:text-violet-200",
		dot: "bg-violet-400",
		numPill:
			"bg-violet-100 text-violet-800 dark:bg-violet-300/20 dark:text-violet-200",
	},
	cyan: {
		border: "border-cyan-200/85 dark:border-cyan-300/20",
		bg: "bg-cyan-50/75 dark:bg-cyan-300/[0.06]",
		badge:
			"bg-cyan-100/90 text-cyan-800 dark:bg-cyan-300/15 dark:text-cyan-200",
		dot: "bg-cyan-400",
		numPill:
			"bg-cyan-100 text-cyan-800 dark:bg-cyan-300/20 dark:text-cyan-200",
	},
	indigo: {
		border: "border-indigo-200/85 dark:border-indigo-300/20",
		bg: "bg-indigo-50/75 dark:bg-indigo-300/[0.06]",
		badge:
			"bg-indigo-100/90 text-indigo-800 dark:bg-indigo-300/15 dark:text-indigo-200",
		dot: "bg-indigo-400",
		numPill:
			"bg-indigo-100 text-indigo-800 dark:bg-indigo-300/20 dark:text-indigo-200",
	},
	slate: {
		border: "border-stone-200/85 dark:border-white/12",
		bg: "bg-stone-50/80 dark:bg-white/[0.04]",
		badge: "bg-stone-200/70 text-stone-700 dark:bg-white/10 dark:text-stone-200",
		dot: "bg-stone-400",
		numPill:
			"bg-stone-200/80 text-stone-700 dark:bg-white/10 dark:text-stone-200",
	},
};

export interface BentoItemRaw {
	title?: string;
	label?: string;
	badge?: string;
	value?: string | number;
	delta?: string;
	text?: string;
	description?: string;
	tone?: string;
	color?: string;
	span?: number | string;
	size?: string;
	ordered?: boolean;
	items?: unknown[];
	bullets?: string[];
	tags?: string[];
}

function parseSpanHint(span: number | string | undefined): BentoSpanHint {
	const raw = typeof span === "string" ? span.toLowerCase() : span;
	if (raw === 6 || raw === "full" || raw === "xl") return 6;
	if (raw === 4 || raw === "wide" || raw === "lg") return 4;
	if (raw === 3 || raw === "half" || raw === "md") return 3;
	if (raw === 2 || raw === "third" || raw === "sm") return 2;
	return "auto";
}

function resolveTone(raw: string | undefined, idx: number): BentoTone {
	const t = (raw ?? "").toLowerCase();
	if (t === "blue" || t === "sky") return "sky";
	if (t === "green" || t === "emerald") return "emerald";
	if (t === "purple" || t === "violet") return "violet";
	if (t === "teal" || t === "cyan") return "cyan";
	if (t === "orange" || t === "amber" || t === "yellow" || t === "cream")
		return "amber";
	if (t === "indigo") return "indigo";
	if (t === "gray" || t === "neutral" || t === "slate") return "slate";
	return TONE_ROTATION[idx % TONE_ROTATION.length]!;
}

export function BentoBlock({ data }: { data: unknown }) {
	const items: BentoItemRaw[] = Array.isArray(data)
		? data
		: typeof data === "object" &&
			  data !== null &&
			  Array.isArray((data as { items?: unknown[] }).items)
			? (data as { items: BentoItemRaw[] }).items
			: typeof data === "object" &&
				  data !== null &&
				  Array.isArray((data as { cards?: unknown[] }).cards)
				? (data as { cards: BentoItemRaw[] }).cards
				: [];

	const valid = items.filter(
		(it): it is BentoItemRaw => typeof it === "object" && it !== null,
	);
	if (valid.length === 0) return null;

	const balancedSpans = computeBalancedBentoSpans(
		valid.map((item) => parseSpanHint(item.span ?? item.size)),
	);

	return (
		<div className="my-2 grid grid-cols-1 gap-2 md:grid-cols-6">
			{valid.map((item, idx) => {
				const tone = resolveTone(item.tone ?? item.color, idx);
				const cls = TONE_CLASSES[tone];
				const spanClass = spanToColClass(balancedSpans[idx] ?? 6);
				const title = item.title ?? item.label;
				const body = item.text ?? item.description;
				const listItems = Array.isArray(item.items)
					? item.items
					: Array.isArray(item.bullets)
						? item.bullets
						: [];
				const tags = Array.isArray(item.tags) ? item.tags : [];
				const isNumberedList =
					Boolean(item.ordered) ||
					listItems.some(
						(entry) =>
							typeof entry === "string" && /^\s*\d+[.)]\s+/.test(entry),
					);

				return (
					<div
						key={idx}
						className={cn(
							"flex min-w-0 flex-col justify-between overflow-hidden rounded-xl border p-3 transition-colors [overflow-wrap:anywhere]",
							cls.border,
							cls.bg,
							spanClass,
						)}
					>
						<div className="min-w-0 space-y-1.5">
							{title || item.badge ? (
								<div className="flex flex-wrap items-start justify-between gap-1.5">
									{title ? (
										<div className="flex min-w-0 flex-1 items-center gap-1.5">
											<span
												className={cn("size-1.5 shrink-0 rounded-full", cls.dot)}
											/>
											<h4 className="min-w-0 break-words text-[13px] font-semibold leading-snug text-foreground">
												{title}
											</h4>
										</div>
									) : (
										<span />
									)}
									{item.badge ? (
										<span
											className={cn(
												"shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium",
												cls.badge,
											)}
										>
											{item.badge}
										</span>
									) : null}
								</div>
							) : null}

							{item.value !== undefined ? (
								<div className="flex flex-wrap items-baseline gap-2">
									<span className="break-words text-lg font-bold tracking-tight text-foreground tabular-nums">
										{String(item.value)}
									</span>
									{item.delta ? (
										<span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-300">
											{item.delta}
										</span>
									) : null}
								</div>
							) : null}

							{body ? (
								<p className="break-words text-[12.5px] leading-relaxed text-foreground/85">
									{body}
								</p>
							) : null}

							{listItems.length > 0 ? (
								<ul className="space-y-1.5 pt-0.5 text-[12px] text-foreground/85">
									{listItems.map((entry, li) => {
										if (typeof entry === "object" && entry !== null) {
											const rec = entry as {
												label?: string;
												key?: string;
												value?: unknown;
											};
											return (
												<li
													key={li}
													className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-b border-border/35 pb-1 last:border-b-0 last:pb-0"
												>
													<span className="min-w-0 break-words text-muted-foreground">
														{rec.label ?? rec.key ?? ""}
													</span>
													<span className="min-w-0 break-words font-medium text-foreground tabular-nums">
														{String(rec.value ?? "")}
													</span>
												</li>
											);
										}
										const rawText = String(entry);
										const numMatch = rawText.match(/^\s*(\d+)[.)]\s+([\s\S]+)$/);
										const rowTone = TONE_CLASSES[TONE_ROTATION[(idx + li) % TONE_ROTATION.length]!];
										if (isNumberedList || numMatch) {
											const num = numMatch ? numMatch[1]! : String(li + 1);
											const content = numMatch ? numMatch[2]! : rawText;
											return (
												<li
													key={li}
													className="flex items-start gap-2 leading-snug"
												>
													<span
														className={cn(
															"mt-0.5 inline-flex size-[18px] shrink-0 items-center justify-center rounded-full text-[10px] font-semibold tabular-nums",
															rowTone.numPill,
														)}
													>
														{num}
													</span>
													<span className="min-w-0 flex-1 break-words">
														{content}
													</span>
												</li>
											);
										}
										return (
											<li key={li} className="flex items-start gap-1.5 leading-snug">
												<span
													className={cn(
														"mt-1.5 size-1.5 shrink-0 rounded-full",
														rowTone.dot,
													)}
												/>
												<span className="min-w-0 flex-1 break-words">{rawText}</span>
											</li>
										);
									})}
								</ul>
							) : null}
						</div>

						{tags.length > 0 ? (
							<div className="mt-2 flex flex-wrap gap-1 pt-1">
								{tags.map((tag, ti) => (
									<span
										key={ti}
										className="break-words rounded-md border border-border/60 bg-background/60 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
									>
										{String(tag)}
									</span>
								))}
							</div>
						) : null}
					</div>
				);
			})}
		</div>
	);
}
