"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
	ChevronRight,
	Clock,
	ExternalLink,
	FolderOpen,
	FolderPlus,
	GitCommitHorizontal,
	History,
	Layers,
	MessageSquareText,
	Network,
	Plus,
	Search,
	Trash2,
	X,
} from "lucide-react";

import { BrainChatModal } from "@/components/brain/brain-chat-modal";
import { BrainGraphModal } from "@/components/brain/brain-graph-modal";
import { getDesktopApi, type StudyMasteryItem } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/stores/chat-store";
import { useUiStore } from "@/stores/ui-store";
import type {
	BrainCategory,
	BrainEntry,
	BrainEntryType,
	ConversationSummaryItem,
} from "@/types/index";

const ENTRY_TYPES: Array<{ id: BrainEntryType; label: string; badge: string }> = [
	{ id: "fact", label: "Fact / Bio", badge: "bg-blue-500/15 text-blue-400" },
	{ id: "pattern", label: "Language / Pattern", badge: "bg-purple-500/15 text-purple-400" },
	{ id: "preference", label: "Preference", badge: "bg-cyan-500/15 text-cyan-400" },
	{ id: "like", label: "Like", badge: "bg-emerald-500/15 text-emerald-400" },
	{ id: "dislike", label: "Dislike", badge: "bg-rose-500/15 text-rose-400" },
	{ id: "focus", label: "Current Focus", badge: "bg-teal-500/15 text-teal-400" },
	{ id: "decision", label: "Decision", badge: "bg-amber-500/15 text-amber-400" },
];

export function BrainView() {
	const setActiveConversationId = useUiStore((s) => s.setActiveConversationId);
	const brainChatRequested = useUiStore((s) => s.brainChatRequested);
	const setBrainChatRequested = useUiStore((s) => s.setBrainChatRequested);
	const createConversation = useChatStore((s) => s.createConversation);
	const sendMessage = useChatStore((s) => s.sendMessage);

	const [categories, setCategories] = useState<BrainCategory[]>([]);
	const [entries, setEntries] = useState<BrainEntry[]>([]);
	const [summaries, setSummaries] = useState<ConversationSummaryItem[]>([]);
	const [mastery, setMastery] = useState<StudyMasteryItem[]>([]);
	const [brainDir, setBrainDir] = useState("");
	const [loading, setLoading] = useState(true);

	const [selectedPath, setSelectedPath] = useState<string | null>(null);
	const [search, setSearch] = useState("");
	const [statusFilter, setStatusFilter] = useState<"active" | "all" | "decisions">("active");
	const [expandedCardIds, setExpandedCardIds] = useState<Set<string>>(() => new Set());

	// Inline creation / editing modals
	const [addingEntry, setAddingEntry] = useState(false);
	const [entryCategoryPath, setEntryCategoryPath] = useState("identity");
	const [entryType, setEntryType] = useState<BrainEntryType>("fact");
	const [entryTitle, setEntryTitle] = useState("");
	const [entryContent, setEntryContent] = useState("");
	const [entryTopicKey, setEntryTopicKey] = useState("");

	const [addingCategory, setAddingCategory] = useState(false);
	const [catPathInput, setCatPathInput] = useState("");
	const [catNameInput, setCatNameInput] = useState("");
	const [catDescInput, setCatDescInput] = useState("");

	const [brainChatOpen, setBrainChatOpen] = useState(false);
	const [brainGraphOpen, setBrainGraphOpen] = useState(false);

	const refresh = useCallback(async () => {
		try {
			const [data, study] = await Promise.all([
				getDesktopApi().listBrain(),
				getDesktopApi().listStudyMastery().catch(() => [] as StudyMasteryItem[]),
			]);
			setCategories(data.categories);
			setEntries(data.entries);
			setSummaries(data.summaries);
			setMastery(study);
			setBrainDir(data.brainDir);
		} catch {
			// ignore when running without bridge
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		if (brainChatRequested) {
			setBrainChatOpen(true);
			setBrainChatRequested(false);
		}
	}, [brainChatRequested, setBrainChatRequested]);

	useEffect(() => {
		void refresh();
		const unsub = getDesktopApi().onDesktopCommand((cmd) => {
			if (cmd === "brain-updated") {
				void refresh();
			}
		});
		return unsub;
	}, [refresh]);

	const visibleEntries = useMemo(() => {
		const q = search.trim().toLowerCase();
		return entries.filter((e) => {
			if (statusFilter === "active" && e.status !== "active") return false;
			if (statusFilter === "decisions" && e.entryType !== "decision") return false;
			if (selectedPath) {
				if (e.categoryPath !== selectedPath && !e.categoryPath.startsWith(`${selectedPath}/`)) {
					return false;
				}
			}
			if (!q) return true;
			return (
				e.title.toLowerCase().includes(q) ||
				e.content.toLowerCase().includes(q) ||
				e.categoryPath.toLowerCase().includes(q) ||
				e.topicKey.toLowerCase().includes(q)
			);
		});
	}, [entries, search, statusFilter, selectedPath]);

	const activeCategoryObj = useMemo(
		() => (selectedPath ? categories.find((c) => c.path === selectedPath) ?? null : null),
		[categories, selectedPath],
	);

	const displayedCategories = useMemo(() => {
		if (!selectedPath) {
			return categories.filter((c) => c.parentId === null);
		}
		if (!activeCategoryObj) return [];
		return categories.filter((c) => c.parentId === activeCategoryObj.id);
	}, [categories, selectedPath, activeCategoryObj]);

	const breadcrumbs = useMemo(() => {
		if (!selectedPath) return [];
		const parts = selectedPath.split("/");
		const crumbs: Array<{ path: string; name: string }> = [];
		let acc = "";
		for (const part of parts) {
			acc = acc ? `${acc}/${part}` : part;
			const cat = categories.find((c) => c.path === acc);
			crumbs.push({ path: acc, name: cat?.name ?? part });
		}
		return crumbs;
	}, [selectedPath, categories]);

	const toggleExpandCard = (id: string) => {
		setExpandedCardIds((prev) => {
			const next = new Set(prev);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	};

	const handleSaveEntry = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!entryTitle.trim() || !entryContent.trim()) return;
		await getDesktopApi().upsertBrainEntry({
			categoryPath: entryCategoryPath.trim() || selectedPath || "identity",
			topicKey: entryTopicKey.trim() || undefined,
			title: entryTitle.trim(),
			content: entryContent.trim(),
			entryType,
		});
		setAddingEntry(false);
		setEntryTitle("");
		setEntryContent("");
		setEntryTopicKey("");
		await refresh();
	};

	const handleSaveCategory = async (e: React.FormEvent) => {
		e.preventDefault();
		const cleanSlug = catPathInput.trim() || catNameInput.trim();
		if (!cleanSlug) return;
		const fullPath =
			selectedPath && !cleanSlug.includes("/")
				? `${selectedPath}/${cleanSlug}`
				: cleanSlug;
		await getDesktopApi().upsertBrainCategory({
			path: fullPath,
			name: catNameInput.trim() || undefined,
			description: catDescInput.trim() || undefined,
		});
		setAddingCategory(false);
		setCatPathInput("");
		setCatNameInput("");
		setCatDescInput("");
		await refresh();
	};

	const entryBadge = (type: BrainEntryType) =>
		ENTRY_TYPES.find((t) => t.id === type) ?? ENTRY_TYPES[0]!;

	const activeCount = entries.filter((e) => e.status === "active").length;
	const supersededCount = entries.filter((e) => e.status === "superseded").length;

	return (
		<main className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6 sm:py-8">
			<div className="mx-auto max-w-4xl space-y-6">
				{/* Clean ChatGPT-style Top Bar */}
				<div className="flex flex-wrap items-start justify-between gap-4 border-b border-border/70 pb-5">
					<div className="min-w-0">
						<h1 className="text-2xl font-semibold tracking-tight text-foreground">
							Second Brain
						</h1>
						<p className="mt-1 text-xs text-muted-foreground">
							{categories.length} categories · {activeCount} active ·{" "}
							{supersededCount} history ·{" "}
							<span className="font-mono text-[11px]">{brainDir || "brain/"}</span>
						</p>
					</div>
					<div className="flex flex-wrap items-center gap-1.5">
						<button
							type="button"
							onClick={() => setBrainGraphOpen(true)}
							title="Open interactive Neural Brain Graph"
							className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-[var(--sidebar-hover)]"
						>
							<Network className="size-3.5 text-muted-foreground" />
							Graph
						</button>
						<button
							type="button"
							onClick={() => setBrainChatOpen(true)}
							title="Manage Second Brain with AI Chat"
							className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-[var(--sidebar-hover)]"
						>
							<MessageSquareText className="size-3.5 text-muted-foreground" />
							Brain Chat
						</button>
						<button
							type="button"
							onClick={() => void getDesktopApi().openBrainFolder()}
							className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-[var(--sidebar-hover)] hover:text-foreground"
						>
							<FolderOpen className="size-3.5" />
							Folder
						</button>
						<button
							type="button"
							onClick={() => {
								setCatPathInput("");
								setCatNameInput("");
								setCatDescInput("");
								setAddingCategory(true);
							}}
							className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-[var(--sidebar-hover)] hover:text-foreground"
						>
							<FolderPlus className="size-3.5" />
							{selectedPath ? "Subcategory" : "Category"}
						</button>
						<button
							type="button"
							onClick={() => {
								setEntryCategoryPath(selectedPath ?? "identity");
								setAddingEntry(true);
							}}
							className="inline-flex items-center gap-1.5 rounded-full bg-foreground px-3.5 py-1.5 text-xs font-medium text-background transition-opacity hover:opacity-90"
						>
							<Plus className="size-3.5" />
							Add
						</button>
					</div>
				</div>

				{/* Breadcrumbs + Search & Filter */}
				<div className="flex flex-wrap items-center justify-between gap-3">
					<nav aria-label="Brain categories breadcrumb" className="flex flex-wrap items-center gap-1 text-xs">
						<button
							type="button"
							onClick={() => setSelectedPath(null)}
							className={cn(
								"rounded-lg px-2 py-1 font-medium transition-colors",
								selectedPath === null
									? "bg-foreground text-background"
									: "text-muted-foreground hover:bg-[var(--sidebar-hover)] hover:text-foreground",
							)}
						>
							All Categories
						</button>
						{breadcrumbs.map((crumb) => (
							<div key={crumb.path} className="flex items-center gap-1">
								<ChevronRight className="size-3.5 text-muted-foreground" />
								<button
									type="button"
									onClick={() => setSelectedPath(crumb.path)}
									className={cn(
										"rounded-lg px-2 py-1 font-medium transition-colors",
										selectedPath === crumb.path
											? "bg-foreground text-background"
											: "text-muted-foreground hover:bg-[var(--sidebar-hover)] hover:text-foreground",
									)}
								>
									{crumb.name}
								</button>
							</div>
						))}
					</nav>

					<div className="flex flex-wrap items-center gap-2">
						<div className="relative">
							<Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
							<input
								type="text"
								value={search}
								onChange={(e) => setSearch(e.target.value)}
								placeholder="Search Brain…"
								className="h-8 w-44 rounded-lg border border-border bg-background pl-8 pr-2.5 text-xs text-foreground focus:outline-none sm:w-56"
							/>
						</div>
						<div className="flex items-center rounded-lg border border-border bg-background p-0.5 text-[11px]">
							{(
								[
									{ id: "active", label: "Active" },
									{ id: "decisions", label: "Decisions" },
									{ id: "all", label: "All + History" },
								] as const
							).map((f) => (
								<button
									key={f.id}
									type="button"
									onClick={() => setStatusFilter(f.id)}
									className={cn(
										"rounded-md px-2.5 py-1 font-medium transition-colors",
										statusFilter === f.id
											? "bg-[var(--sidebar-active)] text-foreground"
											: "text-muted-foreground hover:text-foreground",
									)}
								>
									{f.label}
								</button>
							))}
						</div>
					</div>
				</div>

				{/* Spaced-Repetition Study Mastery (shown when quizzes have been taken) */}
				{mastery.length > 0 && !selectedPath && !search.trim() ? (
					<section className="space-y-2.5">
						<div className="flex items-center justify-between gap-2">
							<h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
								Study Mastery &amp; Spaced Repetition ({mastery.length})
							</h2>
						</div>
						<div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
							{mastery.slice(0, 6).map((item) => {
								const total = item.correctCount + item.wrongCount;
								const pct = total > 0 ? Math.round((item.correctCount / total) * 100) : 0;
								const isDue = item.nextReviewAt <= Date.now();
								return (
									<div
										key={item.id}
										className="flex min-w-0 flex-col justify-between gap-2 rounded-xl border border-border/80 bg-muted/15 p-3"
									>
										<div className="flex items-start justify-between gap-2">
											<p className="min-w-0 truncate text-xs font-semibold text-foreground">
												{item.topic}
											</p>
											<span
												className={cn(
													"shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium",
													isDue
														? "bg-amber-500/15 text-amber-600 dark:text-amber-300"
														: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300",
												)}
											>
												{isDue ? "Due" : `In ${Math.max(1, Math.round(item.intervalDays))}d`}
											</span>
										</div>
										<div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
											<span className="tabular-nums">
												{pct}% · streak {item.streak}
											</span>
											<div className="flex items-center gap-1.5">
												<button
													type="button"
													onClick={async () => {
														const conv = await createConversation({
															title: `Review: ${item.topic}`.slice(0, 46),
														});
														setActiveConversationId(conv.id);
														void sendMessage(
															conv.id,
															`Give me a quick 3-question interactive quiz to review "${item.topic}" (especially mistakes I've made).`,
															{ mode: "study" },
														);
													}}
													className="font-medium text-foreground hover:underline"
												>
													Practice →
												</button>
												<button
													type="button"
													aria-label={`Delete mastery ${item.topic}`}
													onClick={() => {
														void getDesktopApi()
															.deleteStudyMastery(item.id)
															.then(() => refresh());
													}}
													className="text-muted-foreground hover:text-rose-500"
												>
													<Trash2 className="size-3" />
												</button>
											</div>
										</div>
									</div>
								);
							})}
						</div>
					</section>
				) : null}

				{/* Nested Category Grid */}
				{displayedCategories.length > 0 && !search.trim() ? (
					<section className="space-y-2.5">
						<div className="flex items-center gap-2">
							<Layers className="size-3.5 text-muted-foreground" />
							<h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
								{selectedPath ? `Sub-categories in ${activeCategoryObj?.name ?? selectedPath}` : "Category Grid (Expandable & Nested)"}
							</h2>
						</div>
						<div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
							{displayedCategories.map((cat) => {
								const subCats = categories.filter((c) => c.parentId === cat.id);
								const catEntries = visibleEntries.filter(
									(e) =>
										e.categoryPath === cat.path ||
										e.categoryPath.startsWith(`${cat.path}/`),
								);
								const expanded = expandedCardIds.has(cat.id);
								const previewRows = expanded ? catEntries : catEntries.slice(0, 3);

								return (
									<div
										key={cat.id}
										className="flex flex-col rounded-2xl border border-border bg-muted/20 p-4 transition-colors hover:border-foreground/25"
									>
										<div className="flex items-start justify-between gap-2">
											<button
												type="button"
												onClick={() => setSelectedPath(cat.path)}
												className="flex min-w-0 flex-1 items-center gap-2 text-left"
											>
												<span
													className="size-2.5 shrink-0 rounded-full"
													style={{ backgroundColor: cat.color ?? "#3b82f6" }}
												/>
												<span className="truncate text-sm font-semibold text-foreground hover:underline">
													{cat.name}
												</span>
											</button>
											<span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">
												{catEntries.length}
											</span>
										</div>

										{cat.description ? (
											<p className="mt-1 line-clamp-2 text-[11.5px] text-muted-foreground">
												{cat.description}
											</p>
										) : null}

										{/* Nested child categories pills */}
										{subCats.length > 0 ? (
											<div className="mt-2.5 flex flex-wrap gap-1.5">
												{subCats.map((sub) => {
													const subCount = visibleEntries.filter(
														(e) =>
															e.categoryPath === sub.path ||
															e.categoryPath.startsWith(`${sub.path}/`),
													).length;
													return (
														<button
															key={sub.id}
															type="button"
															onClick={() => setSelectedPath(sub.path)}
															className="inline-flex items-center gap-1 rounded-full border border-border bg-background/80 px-2 py-0.5 text-[11px] text-foreground/90 transition-colors hover:border-blue-500/50 hover:text-blue-400"
														>
															<span
																className="size-1.5 rounded-full"
																style={{ backgroundColor: sub.color ?? "#3b82f6" }}
															/>
															<span>{sub.name}</span>
															<span className="text-[10px] text-muted-foreground">
																({subCount})
															</span>
														</button>
													);
												})}
											</div>
										) : null}

										{/* Unlimited expandable rows inside category card */}
										{previewRows.length > 0 ? (
											<ul className="mt-3 space-y-1.5 border-t border-border/60 pt-2.5">
												{previewRows.map((row) => (
													<li
														key={row.id}
														className={cn(
															"rounded-lg bg-background/60 px-2.5 py-1.5 text-xs",
															row.status === "superseded" && "opacity-60",
														)}
													>
														<div className="flex items-center justify-between gap-1.5">
															<span
																className={cn(
																	"truncate font-medium text-foreground",
																	row.status === "superseded" && "line-through",
																)}
															>
																{row.title}
															</span>
															<span className="shrink-0 text-[10px] text-muted-foreground tabular-nums">
																{row.eventDate}
															</span>
														</div>
														<p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">
															{row.content}
														</p>
													</li>
												))}
											</ul>
										) : (
											<p className="mt-3 border-t border-border/50 pt-2.5 text-[11px] text-muted-foreground/70">
												No items yet — auto-captures from chats or click + Add
											</p>
										)}

										<div className="mt-3 flex items-center justify-between gap-2 pt-1 text-[11px]">
											{catEntries.length > 3 ? (
												<button
													type="button"
													onClick={() => toggleExpandCard(cat.id)}
													className="font-medium text-blue-400 hover:underline"
												>
													{expanded ? "Collapse rows" : `Expand all (${catEntries.length})`}
												</button>
											) : (
												<span />
											)}
											<button
												type="button"
												onClick={() => {
													setEntryCategoryPath(cat.path);
													setAddingEntry(true);
												}}
												className="font-medium text-muted-foreground hover:text-foreground"
											>
												+ Add here
											</button>
										</div>
									</div>
								);
							})}
						</div>
					</section>
				) : null}

				{/* Entries Table / Cards for current scope (supports unlimited rows) */}
				<section className="space-y-3">
					<div className="flex items-center justify-between">
						<h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
							{selectedPath
								? `Entries in ${activeCategoryObj?.name ?? selectedPath} (${visibleEntries.length})`
								: `All Brain Entries (${visibleEntries.length})`}
						</h2>
						{activeCategoryObj && activeCategoryObj.parentId !== null ? (
							<button
								type="button"
								onClick={async () => {
									await getDesktopApi().deleteBrainCategory(activeCategoryObj.id);
									setSelectedPath(null);
									await refresh();
								}}
								className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-muted-foreground hover:bg-red-500/15 hover:text-red-400"
							>
								<Trash2 className="size-3.5" />
								Delete category
							</button>
						) : null}
					</div>

					{loading ? (
						<p className="py-8 text-center text-sm text-muted-foreground">
							Loading Second Brain…
						</p>
					) : visibleEntries.length === 0 ? (
						<div className="rounded-2xl border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
							No matching Brain records yet. Chat naturally about your preferences, food, DOB, location, languages, projects, or decisions—or click <strong>Add Memory / Decision</strong>.
						</div>
					) : (
						<div className="grid gap-3 sm:grid-cols-2">
							{visibleEntries.map((item) => {
								const badge = entryBadge(item.entryType);
								const superseded = item.status === "superseded";
								return (
									<div
										key={item.id}
										className={cn(
											"flex flex-col justify-between rounded-2xl border border-border bg-muted/20 p-4 transition-colors",
											superseded && "border-dashed opacity-70",
										)}
									>
										<div>
											<div className="flex flex-wrap items-center justify-between gap-2">
												<div className="flex flex-wrap items-center gap-1.5">
													<span className={cn("rounded-full px-2 py-0.5 text-[10.5px] font-medium", badge.badge)}>
														{badge.label}
													</span>
													<button
														type="button"
														onClick={() => setSelectedPath(item.categoryPath)}
														className="rounded-full border border-border bg-background px-2 py-0.5 font-mono text-[10.5px] text-muted-foreground hover:text-foreground"
													>
														{item.categoryPath}
													</button>
													{superseded ? (
														<span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-400">
															<History className="size-2.5" />
															Superseded
														</span>
													) : item.supersedesId ? (
														<span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
															<GitCommitHorizontal className="size-2.5" />
															Updated decision
														</span>
													) : null}
												</div>
												<button
													type="button"
													aria-label={`Delete ${item.title}`}
													onClick={async () => {
														await getDesktopApi().deleteBrainEntry(item.id);
														await refresh();
													}}
													className="rounded-lg p-1 text-muted-foreground hover:bg-red-500/15 hover:text-red-400"
												>
													<Trash2 className="size-3.5" />
												</button>
											</div>

											<h3
												className={cn(
													"mt-2 text-sm font-semibold text-foreground",
													superseded && "line-through",
												)}
											>
												{item.title}
											</h3>
											<p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-foreground/85">
												{item.content}
											</p>
										</div>

										<div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-2 text-[11px] text-muted-foreground">
											<span className="inline-flex items-center gap-1 tabular-nums">
												<Clock className="size-3" />
												{item.eventDate} · {item.eventTime}
											</span>
											{item.sourceConversationId ? (
												<button
													type="button"
													onClick={() => setActiveConversationId(item.sourceConversationId)}
													className="inline-flex items-center gap-1 font-medium text-blue-400 hover:underline"
												>
													<span>Source chat</span>
													<ExternalLink className="size-3" />
												</button>
											) : (
												<span className="font-mono text-[10px] opacity-75">
													{item.topicKey}
												</span>
											)}
										</div>
									</div>
								);
							})}
						</div>
					)}
				</section>

				{/* Recent Indexed Chat Summaries */}
				{summaries.length > 0 && !selectedPath ? (
					<section className="space-y-2.5">
						<h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
							Cross-Chat Reference Index ({summaries.length} recent conversations)
						</h2>
						<div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
							{summaries.slice(0, 9).map((s) => (
								<button
									key={s.conversationId}
									type="button"
									onClick={() => setActiveConversationId(s.conversationId)}
									className="flex flex-col rounded-xl border border-border bg-muted/15 p-3 text-left transition-colors hover:border-foreground/30 hover:bg-[var(--sidebar-hover)]"
								>
									<span className="truncate text-xs font-semibold text-foreground">
										{s.title}
									</span>
									<span className="mt-1 line-clamp-2 text-[11.5px] text-muted-foreground">
										{s.summary}
									</span>
								</button>
							))}
						</div>
					</section>
				) : null}
			</div>

			{/* Add / Update Brain Entry Modal */}
			{addingEntry ? (
				<div
					role="dialog"
					aria-modal="true"
					aria-label="Add Brain Entry"
					className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
					onClick={() => setAddingEntry(false)}
				>
					<form
						onSubmit={handleSaveEntry}
						onClick={(e) => e.stopPropagation()}
						className="w-full max-w-md space-y-3 rounded-2xl border border-[var(--popover-border)] bg-[var(--surface-popover)] p-5 shadow-2xl"
					>
						<div className="flex items-center justify-between border-b border-border pb-2.5">
							<h2 className="text-base font-semibold">Add to Second Brain</h2>
							<button
								type="button"
								onClick={() => setAddingEntry(false)}
								className="rounded-lg p-1 text-muted-foreground hover:text-foreground"
							>
								<X className="size-4" />
							</button>
						</div>
						<div className="space-y-1">
							<label className="text-xs font-medium text-muted-foreground">
								Nested Category Path (creates new categories automatically)
							</label>
							<input
								type="text"
								required
								value={entryCategoryPath}
								onChange={(e) => setEntryCategoryPath(e.target.value)}
								placeholder="e.g. projects/software/himal-ai or food/spicy"
								className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm focus:outline-none"
							/>
						</div>
						<div className="grid grid-cols-2 gap-2">
							<div className="space-y-1">
								<label className="text-xs font-medium text-muted-foreground">Type</label>
								<select
									value={entryType}
									onChange={(e) => setEntryType(e.target.value as BrainEntryType)}
									className="w-full rounded-xl border border-border bg-background px-2.5 py-2 text-sm focus:outline-none"
								>
									{ENTRY_TYPES.map((t) => (
										<option key={t.id} value={t.id}>
											{t.label}
										</option>
									))}
								</select>
							</div>
							<div className="space-y-1">
								<label className="text-xs font-medium text-muted-foreground">
									Topic Key (optional, for updates)
								</label>
								<input
									type="text"
									value={entryTopicKey}
									onChange={(e) => setEntryTopicKey(e.target.value)}
									placeholder="e.g. decisions.stack"
									className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm focus:outline-none"
								/>
							</div>
						</div>
						<div className="space-y-1">
							<label className="text-xs font-medium text-muted-foreground">Title</label>
							<input
								type="text"
								required
								value={entryTitle}
								onChange={(e) => setEntryTitle(e.target.value)}
								placeholder="e.g. Favorite Food or Desktop Architecture"
								className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm focus:outline-none"
							/>
						</div>
						<div className="space-y-1">
							<label className="text-xs font-medium text-muted-foreground">Details</label>
							<textarea
								required
								rows={3}
								value={entryContent}
								onChange={(e) => setEntryContent(e.target.value)}
								placeholder="Exact preference, fact, or decision…"
								className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm focus:outline-none"
							/>
						</div>
						<div className="flex justify-end gap-2 pt-2">
							<button
								type="button"
								onClick={() => setAddingEntry(false)}
								className="rounded-xl border border-border px-3.5 py-2 text-xs font-medium hover:bg-[var(--sidebar-hover)]"
							>
								Cancel
							</button>
							<button
								type="submit"
								className="rounded-xl bg-foreground px-4 py-2 text-xs font-medium text-background"
							>
								Save to Brain
							</button>
						</div>
					</form>
				</div>
			) : null}

			{/* Add Nested Category Modal */}
			{addingCategory ? (
				<div
					role="dialog"
					aria-modal="true"
					aria-label="New Brain Category"
					className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
					onClick={() => setAddingCategory(false)}
				>
					<form
						onSubmit={handleSaveCategory}
						onClick={(e) => e.stopPropagation()}
						className="w-full max-w-md space-y-3 rounded-2xl border border-[var(--popover-border)] bg-[var(--surface-popover)] p-5 shadow-2xl"
					>
						<div className="flex items-center justify-between border-b border-border pb-2.5">
							<h2 className="text-base font-semibold">
								{selectedPath ? `New Sub-category in ${selectedPath}` : "New Brain Category"}
							</h2>
							<button
								type="button"
								onClick={() => setAddingCategory(false)}
								className="rounded-lg p-1 text-muted-foreground hover:text-foreground"
							>
								<X className="size-4" />
							</button>
						</div>
						<div className="space-y-1">
							<label className="text-xs font-medium text-muted-foreground">
								Display Name
							</label>
							<input
								type="text"
								required
								value={catNameInput}
								onChange={(e) => {
									setCatNameInput(e.target.value);
									if (!catPathInput) {
										setCatPathInput(
											e.target.value
												.toLowerCase()
												.replace(/[^a-z0-9]+/g, "-")
												.replace(/^-+|-+$/g, ""),
										);
									}
								}}
								placeholder="e.g. Hardware Projects, Travel, Music"
								className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm focus:outline-none"
							/>
						</div>
						<div className="space-y-1">
							<label className="text-xs font-medium text-muted-foreground">
								Nested Path (use / for deeper nesting)
							</label>
							<input
								type="text"
								value={catPathInput}
								onChange={(e) => setCatPathInput(e.target.value)}
								placeholder={selectedPath ? `${selectedPath}/custom-topic` : "e.g. projects/ai-research"}
								className="w-full rounded-xl border border-border bg-background px-3 py-2 font-mono text-xs focus:outline-none"
							/>
						</div>
						<div className="space-y-1">
							<label className="text-xs font-medium text-muted-foreground">
								Description (optional)
							</label>
							<input
								type="text"
								value={catDescInput}
								onChange={(e) => setCatDescInput(e.target.value)}
								placeholder="What kind of knowledge lives here?"
								className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm focus:outline-none"
							/>
						</div>
						<div className="flex justify-end gap-2 pt-2">
							<button
								type="button"
								onClick={() => setAddingCategory(false)}
								className="rounded-xl border border-border px-3.5 py-2 text-xs font-medium hover:bg-[var(--sidebar-hover)]"
							>
								Cancel
							</button>
							<button
								type="submit"
								className="rounded-xl bg-foreground px-4 py-2 text-xs font-medium text-background"
							>
								Create Category
							</button>
						</div>
					</form>
				</div>
			) : null}

			<BrainChatModal
				open={brainChatOpen}
				onClose={() => setBrainChatOpen(false)}
				entryCount={activeCount}
				onBrainChanged={refresh}
			/>

			<BrainGraphModal
				open={brainGraphOpen}
				onClose={() => setBrainGraphOpen(false)}
				categories={categories}
				entries={entries}
				onBrainChanged={refresh}
			/>
		</main>
	);
}
