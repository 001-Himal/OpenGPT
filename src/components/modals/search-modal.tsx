import { useEffect, useMemo, useState } from "react";
import { MessageSquare, X } from "lucide-react";

import { NewChatIcon, SearchIcon } from "@/components/icons/chatgpt-icons";
import { getDesktopApi } from "@/lib/desktop";
import { useChatStore } from "@/stores/chat-store";
import { useUiStore } from "@/stores/ui-store";
import type { Conversation } from "@/types/index";

function bucketLabel(ts: number): string {
	const now = new Date();
	const startToday = new Date(
		now.getFullYear(),
		now.getMonth(),
		now.getDate(),
	).getTime();
	const dayMs = 86_400_000;
	if (ts >= startToday) return "Today";
	if (ts >= startToday - dayMs) return "Yesterday";
	if (ts >= startToday - 7 * dayMs) return "Previous 7 Days";
	return "Older";
}

export function SearchModal() {
	const open = useUiStore((s) => s.searchOpen);
	const setOpen = useUiStore((s) => s.setSearchOpen);
	const setActiveConversationId = useUiStore((s) => s.setActiveConversationId);
	const conversations = useChatStore((s) => s.conversations);
	const createConversation = useChatStore((s) => s.createConversation);

	const [query, setQuery] = useState("");
	const [ftsHits, setFtsHits] = useState<
		Array<{ conversationId: string; title: string; snippet: string }>
	>([]);

	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
				e.preventDefault();
				setOpen(!open);
			} else if (e.key === "Escape" && open) {
				setOpen(false);
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [open, setOpen]);

	useEffect(() => {
		if (!open) {
			setQuery("");
			setFtsHits([]);
		}
	}, [open]);

	useEffect(() => {
		const q = query.trim();
		if (!open || !q) {
			setFtsHits([]);
			return;
		}
		let cancelled = false;
		void getDesktopApi()
			.searchConversations(q)
			.then((hits) => {
				if (!cancelled) setFtsHits(hits);
			})
			.catch(() => {
				if (!cancelled) setFtsHits([]);
			});
		return () => {
			cancelled = true;
		};
	}, [open, query]);

	const recentGrouped = useMemo(() => {
		const live = [...conversations]
			.filter((c) => c.archivedAt == null)
			.sort(
				(a, b) =>
					(b.lastMessageAt ?? b.updatedAt) -
					(a.lastMessageAt ?? a.updatedAt),
			)
			.slice(0, 20);
		const groups: { label: string; items: Conversation[] }[] = [];
		for (const item of live) {
			const label = bucketLabel(item.lastMessageAt ?? item.updatedAt);
			let group = groups.find((g) => g.label === label);
			if (!group) {
				group = { label, items: [] };
				groups.push(group);
			}
			group.items.push(item);
		}
		return groups;
	}, [conversations]);

	if (!open) return null;

	return (
		<div
			role="dialog"
			aria-modal="true"
			aria-label="Search chats"
			className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-[12vh] backdrop-blur-[2px]"
			onClick={() => setOpen(false)}
		>
			<div
				className="w-full max-w-xl overflow-hidden rounded-2xl border border-[var(--popover-border)] bg-[var(--surface-popover)] shadow-2xl"
				onClick={(e) => e.stopPropagation()}
			>
				<div className="flex items-center gap-3 border-b border-border px-4 py-3">
					<SearchIcon className="size-[18px] shrink-0 text-muted-foreground" />
					<input
						type="text"
						autoFocus
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						placeholder="Search chats & messages…"
						aria-label="Search chats"
						className="min-w-0 flex-1 bg-transparent text-[15px] text-foreground placeholder:text-muted-foreground focus:outline-none"
					/>
					<button
						type="button"
						aria-label="Close search"
						onClick={() => setOpen(false)}
						className="inline-flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-[var(--sidebar-hover)] hover:text-foreground"
					>
						<X className="size-4" />
					</button>
				</div>

				<div className="max-h-[55vh] overflow-y-auto p-2">
					<button
						type="button"
						onClick={() => {
							setOpen(false);
							void createConversation().then((c) => {
								setActiveConversationId(c.id);
							});
						}}
						className="mb-1 flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-foreground transition-colors hover:bg-[var(--sidebar-hover)]"
					>
						<NewChatIcon className="size-4 text-muted-foreground" />
						<span>New chat</span>
					</button>

					{query.trim() ? (
						ftsHits.length === 0 ? (
							<p className="px-3 py-6 text-center text-sm text-muted-foreground">
								No matching conversations found.
							</p>
						) : (
							<ul className="mt-1 space-y-0.5">
								{ftsHits.map((hit) => (
									<li key={hit.conversationId}>
										<button
											type="button"
											onClick={() => {
												setOpen(false);
												setActiveConversationId(hit.conversationId);
											}}
											className="flex w-full items-start gap-3 rounded-xl px-3 py-2 text-left text-[13.5px] text-foreground transition-colors hover:bg-[var(--sidebar-hover)]"
										>
											<MessageSquare className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
											<div className="min-w-0 flex-1">
												<div className="truncate font-medium">{hit.title}</div>
												{hit.snippet !== hit.title ? (
													<div className="truncate text-xs text-muted-foreground">
														{hit.snippet}
													</div>
												) : null}
											</div>
										</button>
									</li>
								))}
							</ul>
						)
					) : recentGrouped.length === 0 ? (
						<p className="px-3 py-6 text-center text-sm text-muted-foreground">
							No conversations yet.
						</p>
					) : (
						recentGrouped.map((group) => (
							<div key={group.label} className="mt-2">
								<p className="px-3 pb-1 text-[11px] font-medium text-muted-foreground">
									{group.label}
								</p>
								<ul className="space-y-0.5">
									{group.items.map((conv) => (
										<li key={conv.id}>
											<button
												type="button"
												onClick={() => {
													setOpen(false);
													setActiveConversationId(conv.id);
												}}
												className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-[13.5px] text-foreground transition-colors hover:bg-[var(--sidebar-hover)]"
											>
												<MessageSquare className="size-4 shrink-0 text-muted-foreground" />
												<span className="truncate">{conv.title}</span>
											</button>
										</li>
									))}
								</ul>
							</div>
						))
					)}
				</div>
			</div>
		</div>
	);
}
