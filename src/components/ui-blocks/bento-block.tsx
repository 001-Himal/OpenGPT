"use client";

import { cn } from "@/lib/utils";

type BentoTone = "sky" | "emerald" | "violet" | "cyan" | "amber" | "indigo" | "slate";

const TONE_ROTATION: BentoTone[] = ["sky", "emerald", "violet", "cyan", "amber", "indigo"];

const TONE_CLASSES: Record<
	BentoTone,
	{ border: string; bg: string; badge: string; dot: string }
> = {
	sky: {
		border: "border-sky-500/25",
		bg: "bg-sky-500/[0.05]",
		badge: "bg-sky-500/15 text-sky-600 dark:text-sky-300",
		dot: "bg-sky-400",
	},
	emerald: {
		border: "border-emerald-500/25",
		bg: "bg-emerald-500/[0.05]",
		badge: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300",
		dot: "bg-emerald-400",
	},
	violet: {
		border: "border-violet-500/25",
		bg: "bg-violet-500/[0.05]",
		badge: "bg-violet-500/15 text-violet-600 dark:text-violet-300",
		dot: "bg-violet-400",
	},
	cyan: {
		border: "border-cyan-500/25",
		bg: "bg-cyan-500/[0.05]",
		badge: "bg-cyan-500/15 text-cyan-600 dark:text-cyan-300",
		dot: "bg-cyan-400",
	},
	amber: {
		border: "border-amber-500/25",
		bg: "bg-amber-500/[0.05]",
		badge: "bg-amber-500/15 text-amber-600 dark:text-amber-300",
		dot: "bg-amber-400",
	},
	indigo: {
		border: "border-indigo-500/25",
		bg: "bg-indigo-500/[0.05]",
		badge: "bg-indigo-500/15 text-indigo-600 dark:text-indigo-300",
		dot: "bg-indigo-400",
	},
	slate: {
		border: "border-border",
		bg: "bg-muted/30",
		badge: "bg-muted text-muted-foreground",
		dot: "bg-slate-400",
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
	items?: unknown[];
	bullets?: string[];
	tags?: string[];
}

function resolveSpanClass(span: number | string | undefined, idx: number, total: number): string {
	const raw = typeof span === "string" ? span.toLowerCase() : span;
	if (raw === 6 || raw === "full" || raw === "xl") return "md:col-span-6";
	if (raw === 4 || raw === "wide" || raw === "lg") return "md:col-span-4";
	if (raw === 3 || raw === "half" || raw === "md") return "md:col-span-3";
	if (raw === 2 || raw === "third" || raw === "sm") return "md:col-span-2";

	// Organic default varied sizing when not explicitly specified
	if (total === 1) return "md:col-span-6";
	if (total === 2) return idx === 0 ? "md:col-span-4" : "md:col-span-2";
	if (total === 3) return "md:col-span-2";
	if (total === 4) return idx === 0 || idx === 3 ? "md:col-span-4" : "md:col-span-2";
	const pattern = [3, 3, 2, 4, 2, 2, 2];
	const cols = pattern[idx % pattern.length]!;
	return cols === 4 ? "md:col-span-4" : cols === 2 ? "md:col-span-2" : "md:col-span-3";
}

function resolveTone(raw: string | undefined, idx: number): BentoTone {
	const t = (raw ?? "").toLowerCase();
	if (t === "blue" || t === "sky") return "sky";
	if (t === "green" || t === "emerald") return "emerald";
	if (t === "purple" || t === "violet") return "violet";
	if (t === "teal" || t === "cyan") return "cyan";
	if (t === "orange" || t === "amber" || t === "yellow") return "amber";
	if (t === "indigo") return "indigo";
	if (t === "gray" || t === "neutral" || t === "slate") return "slate";
	return TONE_ROTATION[idx % TONE_ROTATION.length]!;
}

export function BentoBlock({ data }: { data: unknown }) {
	const items: BentoItemRaw[] = Array.isArray(data)
		? data
		: typeof data === "object" && data !== null && Array.isArray((data as { items?: unknown[] }).items)
			? ((data as { items: BentoItemRaw[] }).items)
			: typeof data === "object" && data !== null && Array.isArray((data as { cards?: unknown[] }).cards)
				? ((data as { cards: BentoItemRaw[] }).cards)
				: [];

	const valid = items.filter(
		(it): it is BentoItemRaw => typeof it === "object" && it !== null,
	);
	if (valid.length === 0) return null;

	return (
		<div className="my-2 grid grid-cols-1 gap-2 md:grid-cols-6">
			{valid.map((item, idx) => {
				const tone = resolveTone(item.tone ?? item.color, idx);
				const cls = TONE_CLASSES[tone];
				const spanClass = resolveSpanClass(item.span ?? item.size, idx, valid.length);
				const title = item.title ?? item.label;
				const body = item.text ?? item.description;
				const listItems = Array.isArray(item.items)
					? item.items
					: Array.isArray(item.bullets)
						? item.bullets
						: [];
				const tags = Array.isArray(item.tags) ? item.tags : [];

				return (
					<div
						key={idx}
						className={cn(
							"flex min-w-0 flex-col justify-between rounded-xl border p-3 transition-colors",
							cls.border,
							cls.bg,
							spanClass,
						)}
					>
						<div className="space-y-1.5">
							{(title || item.badge) ? (
								<div className="flex items-start justify-between gap-2">
									{title ? (
										<div className="flex min-w-0 items-center gap-1.5">
											<span className={cn("size-1.5 shrink-0 rounded-full", cls.dot)} />
											<h4 className="truncate text-[13px] font-semibold text-foreground">
												{title}
											</h4>
										</div>
									) : <span />}
									{item.badge ? (
										<span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium", cls.badge)}>
											{item.badge}
										</span>
									) : null}
								</div>
							) : null}

							{item.value !== undefined ? (
								<div className="flex items-baseline gap-2">
									<span className="text-lg font-bold tracking-tight text-foreground tabular-nums">
										{String(item.value)}
									</span>
									{item.delta ? (
										<span className="text-[11px] font-medium text-emerald-500 dark:text-emerald-400">
											{item.delta}
										</span>
									) : null}
								</div>
							) : null}

							{body ? (
								<p className="text-[12.5px] leading-relaxed text-foreground/85">
									{body}
								</p>
							) : null}

							{listItems.length > 0 ? (
								<ul className="space-y-1 pt-0.5 text-[12px] text-foreground/85">
									{listItems.map((entry, li) => {
										if (typeof entry === "object" && entry !== null) {
											const rec = entry as { label?: string; key?: string; value?: unknown };
											return (
												<li key={li} className="flex items-baseline justify-between gap-2 border-b border-border/35 pb-0.5 last:border-b-0 last:pb-0">
													<span className="text-muted-foreground">{rec.label ?? rec.key ?? ""}</span>
													<span className="font-medium text-foreground tabular-nums">{String(rec.value ?? "")}</span>
												</li>
											);
										}
										return (
											<li key={li} className="flex items-start gap-1.5 leading-snug">
												<span className={cn("mt-1.5 size-1 shrink-0 rounded-full", cls.dot)} />
												<span className="min-w-0">{String(entry)}</span>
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
										className="rounded-md border border-border/60 bg-background/50 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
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
