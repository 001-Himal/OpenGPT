"use client";

import { useEffect, useState } from "react";
import {
	Check,
	CheckCircle2,
	ListChecks,
	Minus,
	Plus,
	RotateCcw,
	Sparkles,
	XCircle,
} from "lucide-react";

import { useBlockRuntime } from "@/components/message-renderer/block-context";
import { getDesktopApi } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/stores/chat-store";

export interface QuizQuestion {
	question: string;
	options: string[];
	answerIndex?: number;
	explanation?: string;
}

export interface InteractiveBlockProps {
	component: string;
	props: Record<string, unknown>;
}

function resolveAnswerIndex(q: Record<string, unknown>, optionCount: number): number | undefined {
	if (typeof q.answerIndex === "number" && q.answerIndex >= 0 && q.answerIndex < optionCount) {
		return q.answerIndex;
	}
	if (typeof q.correctIndex === "number" && q.correctIndex >= 0 && q.correctIndex < optionCount) {
		return q.correctIndex;
	}
	if (typeof q.answer === "number" && q.answer >= 0 && q.answer < optionCount) {
		return q.answer;
	}
	if (typeof q.answer === "string") {
		const trimmed = q.answer.trim().toUpperCase();
		const letterIdx = ["A", "B", "C", "D", "E"].indexOf(trimmed[0] ?? "");
		if (letterIdx >= 0 && letterIdx < optionCount) return letterIdx;
	}
	return undefined;
}

function QuizCard({ props }: { props: Record<string, unknown> }) {
	const { conversationId } = useBlockRuntime();
	const sendMessage = useChatStore((s) => s.sendMessage);

	const title = typeof props.title === "string" ? props.title : "Quick practice quiz";
	const rawQuestions = Array.isArray(props.questions)
		? props.questions
		: props.question && Array.isArray(props.options)
			? [props]
			: [];
	const questions: QuizQuestion[] = rawQuestions
		.filter((q): q is Record<string, unknown> => typeof q === "object" && q !== null)
		.map((q) => {
			const options = Array.isArray(q.options) ? q.options.map(String) : [];
			return {
				question: String(q.question ?? ""),
				options,
				answerIndex: resolveAnswerIndex(q, options.length),
				explanation:
					typeof q.explanation === "string" ? q.explanation : undefined,
			};
		})
		.filter((q) => q.question && q.options.length > 0);

	const [selected, setSelected] = useState<Record<number, number>>({});
	const [showAllAnswers, setShowAllAnswers] = useState(false);

	if (questions.length === 0) return null;

	const answeredCount = questions.filter((_, i) => selected[i] !== undefined).length;
	const score = questions.reduce((acc, q, i) => {
		if (q.answerIndex !== undefined && selected[i] === q.answerIndex) {
			return acc + 1;
		}
		return acc;
	}, 0);
	const wrongQuestions = questions.filter(
		(q, i) =>
			selected[i] !== undefined &&
			q.answerIndex !== undefined &&
			selected[i] !== q.answerIndex,
	);
	const gradableCount = questions.filter(
		(q) => q.answerIndex !== undefined,
	).length;

	return (
		<div className="h-full rounded-xl border border-violet-500/30 bg-violet-500/[0.04] p-3 sm:p-3.5">
			<div className="mb-3 flex flex-wrap items-center justify-between gap-2">
				<div className="flex items-center gap-2">
					<span className="inline-flex size-6 items-center justify-center rounded-lg bg-violet-500/15 text-violet-400">
						<Sparkles className="size-3.5" />
					</span>
					<h4 className="text-sm font-semibold text-foreground">{title}</h4>
				</div>
				<div className="flex items-center gap-1.5">
					{(answeredCount > 0 || showAllAnswers) && gradableCount > 0 ? (
						<span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-500 dark:text-emerald-400">
							{score} / {gradableCount} correct
						</span>
					) : (
						<span className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
							Click option to check
						</span>
					)}
					{answeredCount > 0 || showAllAnswers ? (
						<button
							type="button"
							onClick={() => {
								setSelected({});
								setShowAllAnswers(false);
							}}
							aria-label="Reset quiz"
							title="Reset quiz"
							className="inline-flex size-7 items-center justify-center rounded-full border border-border text-muted-foreground hover:bg-muted hover:text-foreground"
						>
							<RotateCcw className="size-3.5" />
						</button>
					) : null}
				</div>
			</div>

			<div className="space-y-4">
				{questions.map((q, qi) => {
					const chosenIdx = selected[qi];
					const isRevealed = chosenIdx !== undefined || showAllAnswers;
					return (
						<div key={qi} className="space-y-2">
							<p className="text-sm font-medium text-foreground">
								{questions.length > 1 ? `${qi + 1}. ` : ""}
								{q.question}
							</p>
							<div className="space-y-1.5">
								{q.options.map((opt, oi) => {
									const isChosen = chosenIdx === oi;
									const isCorrect =
										isRevealed &&
										q.answerIndex !== undefined &&
										q.answerIndex === oi;
									const isWrong =
										isRevealed &&
										isChosen &&
										q.answerIndex !== undefined &&
										q.answerIndex !== oi;
									return (
										<button
											key={oi}
											type="button"
											disabled={isRevealed}
											onClick={() => {
												setSelected((prev) => ({ ...prev, [qi]: oi }));
												if (q.answerIndex !== undefined) {
													const isRight = oi === q.answerIndex;
													try {
														void getDesktopApi()
															.recordQuizAttempt({
																topic: title,
																questionKey: `${title}:${q.question.slice(0, 90)}`,
																correct: isRight,
																conversationId: conversationId ?? null,
															})
															.catch(() => undefined);
													} catch {
														// Ignore when desktop bridge is unavailable (tests/browser)
													}
												}
											}}
											className={cn(
												"flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left text-sm transition-colors",
												isCorrect
													? "border-emerald-500/60 bg-emerald-500/12 text-emerald-600 dark:text-emerald-300"
													: isWrong
														? "border-red-500/60 bg-red-500/12 text-red-600 dark:text-red-300"
														: isChosen
															? "border-violet-500/60 bg-violet-500/10 text-foreground"
															: "border-border bg-background/50 text-foreground/90 hover:bg-[var(--sidebar-hover)]",
											)}
										>
											<span
												className={cn(
													"flex size-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold",
													isCorrect
														? "border-emerald-500 bg-emerald-500/20 text-emerald-500"
														: isWrong
															? "border-red-500 bg-red-500/20 text-red-500"
															: isChosen
																? "border-violet-400 text-violet-400"
																: "border-muted-foreground/50 text-muted-foreground",
												)}
											>
												{String.fromCharCode(65 + oi)}
											</span>
											<span className="flex-1">{opt}</span>
											{isCorrect ? (
												<CheckCircle2 className="size-4 shrink-0 text-emerald-500 dark:text-emerald-400" />
											) : isWrong ? (
												<XCircle className="size-4 shrink-0 text-red-500 dark:text-red-400" />
											) : null}
										</button>
									);
								})}
							</div>
							{isRevealed && (q.explanation || q.answerIndex !== undefined) ? (
								<div className="rounded-xl border border-border/70 bg-muted/35 px-3 py-2 text-xs text-muted-foreground">
									{q.answerIndex !== undefined ? (
										<span className="font-semibold text-foreground/90">
											Answer: {String.fromCharCode(65 + q.answerIndex)}
											{q.explanation ? " — " : ""}
										</span>
									) : null}
									{q.explanation}
								</div>
							) : null}
						</div>
					);
				})}
			</div>

			<div className="mt-4 flex flex-wrap items-center gap-2">
				{!showAllAnswers && answeredCount < questions.length ? (
					<button
						type="button"
						onClick={() => setShowAllAnswers(true)}
						className="rounded-full border border-violet-500/35 bg-violet-500/10 px-4 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-violet-500/20"
					>
						Reveal remaining answers
					</button>
				) : null}
				{wrongQuestions.length > 0 && conversationId ? (
					<button
						type="button"
						onClick={() =>
							void sendMessage(
								conversationId,
								`Explain these questions I missed in "${title}" step-by-step:\n` +
									wrongQuestions.map((q, idx) => `${idx + 1}. ${q.question}`).join("\n"),
							)
						}
						className="rounded-full border border-border bg-background/70 px-4 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-[var(--sidebar-hover)]"
					>
						Explain missed ({wrongQuestions.length})
					</button>
				) : null}
			</div>
		</div>
	);
}

interface ChecklistEntry {
	id: string;
	label: string;
	note?: string;
	defaultChecked?: boolean;
}

interface ChecklistGroup {
	heading?: string;
	items: ChecklistEntry[];
}

const CHECKLIST_ACCENTS: Record<
	string,
	{ border: string; bg: string; badge: string; bar: string; check: string }
> = {
	emerald: {
		border: "border-emerald-500/30",
		bg: "bg-emerald-500/[0.04]",
		badge: "bg-emerald-500/15 text-emerald-500 dark:text-emerald-400",
		bar: "bg-emerald-500",
		check: "border-emerald-500 bg-emerald-500 text-white",
	},
	sky: {
		border: "border-sky-500/30",
		bg: "bg-sky-500/[0.04]",
		badge: "bg-sky-500/15 text-sky-500 dark:text-sky-400",
		bar: "bg-sky-500",
		check: "border-sky-500 bg-sky-500 text-white",
	},
	amber: {
		border: "border-amber-500/30",
		bg: "bg-amber-500/[0.04]",
		badge: "bg-amber-500/15 text-amber-500 dark:text-amber-400",
		bar: "bg-amber-500",
		check: "border-amber-500 bg-amber-500 text-slate-950",
	},
	violet: {
		border: "border-violet-500/30",
		bg: "bg-violet-500/[0.04]",
		badge: "bg-violet-500/15 text-violet-500 dark:text-violet-400",
		bar: "bg-violet-500",
		check: "border-violet-500 bg-violet-500 text-white",
	},
	rose: {
		border: "border-rose-500/30",
		bg: "bg-rose-500/[0.04]",
		badge: "bg-rose-500/15 text-rose-500 dark:text-rose-400",
		bar: "bg-rose-500",
		check: "border-rose-500 bg-rose-500 text-white",
	},
};

function normalizeChecklistItems(raw: unknown, prefix: string): ChecklistEntry[] {
	if (!Array.isArray(raw)) return [];
	return raw
		.map((item, idx): ChecklistEntry | null => {
			if (typeof item === "string") {
				return { id: `${prefix}-${idx}`, label: item };
			}
			if (typeof item === "object" && item !== null) {
				const rec = item as Record<string, unknown>;
				const label = String(rec.label ?? rec.title ?? rec.text ?? rec.topic ?? "").trim();
				if (!label) return null;
				return {
					id: `${prefix}-${idx}`,
					label,
					note: typeof rec.note === "string" ? rec.note : typeof rec.subtitle === "string" ? rec.subtitle : undefined,
					defaultChecked: Boolean(rec.checked),
				};
			}
			return null;
		})
		.filter((x): x is ChecklistEntry => x !== null);
}

function ChecklistCard({ props }: { props: Record<string, unknown> }) {
	const { conversationId } = useBlockRuntime();
	const sendMessage = useChatStore((s) => s.sendMessage);

	const title = typeof props.title === "string" ? props.title : "Study Checklist";
	const subtitle = typeof props.subtitle === "string" ? props.subtitle : undefined;
	const accentKey =
		typeof props.accent === "string" && props.accent in CHECKLIST_ACCENTS
			? props.accent
			: "emerald";
	const theme = CHECKLIST_ACCENTS[accentKey]!;

	const groups: ChecklistGroup[] = [];
	if (Array.isArray(props.groups)) {
		props.groups.forEach((g, gi) => {
			if (typeof g === "object" && g !== null) {
				const rec = g as Record<string, unknown>;
				const items = normalizeChecklistItems(rec.items, `g${gi}`);
				if (items.length > 0) {
					groups.push({
						heading: typeof rec.heading === "string" ? rec.heading : typeof rec.title === "string" ? rec.title : undefined,
						items,
					});
				}
			}
		});
	} else {
		const flat = normalizeChecklistItems(props.items, "root");
		if (flat.length > 0) groups.push({ items: flat });
	}

	const allItems = groups.flatMap((g) => g.items);
	const storageKey = `himal-checklist:${conversationId ?? "global"}:${title}`;

	const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>(() => {
		const initial: Record<string, boolean> = {};
		for (const item of allItems) {
			if (item.defaultChecked) initial[item.id] = true;
		}
		if (typeof window !== "undefined") {
			try {
				const saved = window.localStorage.getItem(storageKey);
				if (saved) {
					return { ...initial, ...(JSON.parse(saved) as Record<string, boolean>) };
				}
			} catch {
				// ignore
			}
		}
		return initial;
	});

	useEffect(() => {
		try {
			window.localStorage.setItem(storageKey, JSON.stringify(checkedMap));
		} catch {
			// ignore
		}
	}, [storageKey, checkedMap]);

	if (allItems.length === 0) return null;

	const doneCount = allItems.filter((it) => checkedMap[it.id]).length;
	const pct = Math.round((doneCount / allItems.length) * 100);
	const uncheckedItems = allItems.filter((it) => !checkedMap[it.id]);

	return (
		<div className={cn("h-full rounded-xl border p-3 sm:p-3.5", theme.border, theme.bg)}>
			<div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
				<div className="flex items-center gap-2">
					<span className={cn("inline-flex size-6 items-center justify-center rounded-lg", theme.badge)}>
						<ListChecks className="size-3.5" />
					</span>
					<div>
						<h4 className="text-sm font-semibold text-foreground">{title}</h4>
						{subtitle ? (
							<p className="text-[11px] text-muted-foreground">{subtitle}</p>
						) : null}
					</div>
				</div>
				<span className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium tabular-nums", theme.badge)}>
					{doneCount} / {allItems.length} ({pct}%)
				</span>
			</div>

			<div className="mb-3 h-1.5 w-full overflow-hidden rounded-full bg-muted/60">
				<div
					className={cn("h-full transition-all duration-300", theme.bar)}
					style={{ width: `${pct}%` }}
				/>
			</div>

			<div className="space-y-3">
				{groups.map((group, gi) => (
					<div key={gi} className="space-y-1.5">
						{group.heading ? (
							<div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
								{group.heading}
							</div>
						) : null}
						<div className="space-y-1">
							{group.items.map((item) => {
								const isChecked = Boolean(checkedMap[item.id]);
								return (
									<button
										key={item.id}
										type="button"
										onClick={() =>
											setCheckedMap((prev) => ({
												...prev,
												[item.id]: !prev[item.id],
											}))
										}
										className={cn(
											"flex w-full items-start gap-2.5 rounded-xl border px-3 py-2 text-left text-sm transition-colors",
											isChecked
												? "border-border/40 bg-background/30 text-muted-foreground"
												: "border-border/80 bg-background/60 text-foreground hover:bg-[var(--sidebar-hover)]",
										)}
									>
										<span
											className={cn(
												"mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border transition-colors",
												isChecked ? theme.check : "border-muted-foreground/50 bg-transparent",
											)}
										>
											{isChecked ? <Check className="size-3 stroke-[2.5]" /> : null}
										</span>
										<span className="min-w-0 flex-1">
											<span className={cn("block", isChecked && "line-through opacity-70")}>
												{item.label}
											</span>
											{item.note ? (
												<span className="block text-[11px] text-muted-foreground">
													{item.note}
												</span>
											) : null}
										</span>
									</button>
								);
							})}
						</div>
					</div>
				))}
			</div>

			{conversationId && uncheckedItems.length > 0 && uncheckedItems.length < allItems.length ? (
				<div className="mt-3 flex flex-wrap items-center gap-2">
					<button
						type="button"
						onClick={() =>
							void sendMessage(
								conversationId,
								`Teach or quiz me on the next unchecked items from "${title}": ${uncheckedItems
									.slice(0, 3)
									.map((i) => i.label)
									.join(", ")}`,
							)
						}
						className="rounded-full border border-border bg-background/70 px-3.5 py-1 text-xs font-medium text-foreground hover:bg-[var(--sidebar-hover)]"
					>
						Practice next unchecked →
					</button>
				</div>
			) : null}
		</div>
	);
}

function CounterCard({ props }: { props: Record<string, unknown> }) {
	const initial = typeof props.initial === "number" ? props.initial : 0;
	const label = typeof props.label === "string" ? props.label : "Counter";
	const [count, setCount] = useState(initial);
	return (
		<div className="my-3 inline-flex items-center gap-3 rounded-xl border border-border bg-muted/20 px-4 py-2.5">
			<span className="text-sm font-medium">{label}</span>
			<button
				type="button"
				onClick={() => setCount((c) => c - 1)}
				aria-label="Decrement"
				className="rounded-lg border border-border p-1 hover:bg-muted"
			>
				<Minus className="size-3.5" />
			</button>
			<span className="min-w-8 text-center font-mono text-sm font-semibold">
				{count}
			</span>
			<button
				type="button"
				onClick={() => setCount((c) => c + 1)}
				aria-label="Increment"
				className="rounded-lg border border-border p-1 hover:bg-muted"
			>
				<Plus className="size-3.5" />
			</button>
		</div>
	);
}

function CalculatorCard() {
	const [a, setA] = useState("0");
	const [b, setB] = useState("0");
	const [op, setOp] = useState<"+" | "-" | "*" | "/">("+");
	const na = Number(a) || 0;
	const nb = Number(b) || 0;
	const result =
		op === "+"
			? na + nb
			: op === "-"
				? na - nb
				: op === "*"
					? na * nb
					: nb === 0
						? "∞"
						: Number((na / nb).toFixed(6));
	return (
		<div className="my-3 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/20 p-3 text-sm">
			<input
				type="number"
				value={a}
				onChange={(e) => setA(e.target.value)}
				aria-label="First operand"
				className="w-24 rounded-lg border border-border bg-background px-2 py-1"
			/>
			<select
				value={op}
				onChange={(e) => setOp(e.target.value as typeof op)}
				aria-label="Operator"
				className="rounded-lg border border-border bg-background px-2 py-1"
			>
				<option value="+">+</option>
				<option value="-">-</option>
				<option value="*">×</option>
				<option value="/">÷</option>
			</select>
			<input
				type="number"
				value={b}
				onChange={(e) => setB(e.target.value)}
				aria-label="Second operand"
				className="w-24 rounded-lg border border-border bg-background px-2 py-1"
			/>
			<span className="font-mono font-semibold">= {result}</span>
		</div>
	);
}

export function InteractiveBlock({ component, props }: InteractiveBlockProps) {
	if (component === "checklist" || "groups" in props || "items" in props) {
		return <ChecklistCard props={props} />;
	}
	if (component === "quiz" || "questions" in props || "options" in props) {
		return <QuizCard props={props} />;
	}
	if (component === "counter") return <CounterCard props={props} />;
	if (component === "calculator") return <CalculatorCard />;
	return (
		<div className="my-3 rounded-xl border border-border bg-muted/20 p-3 text-xs text-muted-foreground">
			{JSON.stringify({ component, props })}
		</div>
	);
}
