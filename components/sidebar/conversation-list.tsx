"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { usePathname, useRouter } from "next/navigation";
import { MoreHorizontal } from "lucide-react";

import { useChatStore } from "@/stores/chat-store";
import { cn } from "@/lib/utils";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface ConversationListProps {
	activeConversationId?: string;
	/** Called after navigation (e.g. mobile drawer closes itself). */
	onNavigate?: () => void;
	/** Collapsed desktop sidebar: icon-only initial buttons. */
	collapsed?: boolean;
}

/**
 * Conversation history (Task 7 shell; Task 9 adds item actions).
 * Archived rows are hidden (archivedAt != null) — unarchive is therefore
 * unreachable in the P1 UI (accepted). Items sort by lastMessageAt desc
 * (updatedAt fallback; defensive copy sort over trusted store order).
 * Trailing menu: Rename (inline input, Enter/blur commits, Esc cancels),
 * Archive/Unarchive, Delete (two-step inline red confirm). Errors surface
 * as a small role=alert line above the list.
 */
export function ConversationList({
	activeConversationId,
	onNavigate,
	collapsed = false,
}: ConversationListProps) {
	const router = useRouter();
	const pathname = usePathname();
	const conversations = useChatStore((s) => s.conversations);
	const renameConversation = useChatStore((s) => s.renameConversation);
	const archiveConversation = useChatStore((s) => s.archiveConversation);
	const deleteConversation = useChatStore((s) => s.deleteConversation);

	const [renamingId, setRenamingId] = useState<string | null>(null);
	const [renameValue, setRenameValue] = useState("");
	const [confirmingDeleteId, setConfirmingDeleteId] = useState<
		string | null
	>(null);
	const [actionError, setActionError] = useState<string | null>(null);
	const renameCommittedRef = useRef(false);

	const pathnameId =
		pathname && pathname.startsWith("/chat/")
			? pathname.slice("/chat/".length).split("/")[0]
			: undefined;
	const activeId = activeConversationId ?? pathnameId;

	const visible = [...conversations]
		.filter((c) => c.archivedAt == null)
		.sort(
			(a, b) =>
				(b.lastMessageAt ?? b.updatedAt) -
				(a.lastMessageAt ?? a.updatedAt),
		);

	function showError(error: unknown): void {
		setActionError(
			error instanceof Error && error.message === "no_model_configured"
				? "No model configured. Add an API key in Settings."
				: "Something went wrong. Please try again.",
		);
	}

	async function commitRename(id: string, originalTitle: string): Promise<void> {
		if (renameCommittedRef.current) return;
		renameCommittedRef.current = true;
		const next = renameValue.trim();
		setRenamingId(null);
		if (!next || next === originalTitle) return;
		try {
			await renameConversation(id, next);
		} catch (error) {
			showError(error);
		}
	}

	function handleRenameKeyDown(
		event: KeyboardEvent<HTMLInputElement>,
		id: string,
		originalTitle: string,
	): void {
		if (event.key === "Enter") {
			event.preventDefault();
			void commitRename(id, originalTitle);
		} else if (event.key === "Escape") {
			renameCommittedRef.current = true;
			setRenamingId(null);
		}
	}

	async function handleArchive(id: string, archived: boolean): Promise<void> {
		try {
			await archiveConversation(id, archived);
		} catch (error) {
			showError(error);
		}
	}

	async function handleDelete(id: string): Promise<void> {
		const wasActive = id === activeId;
		setConfirmingDeleteId(null);
		try {
			await deleteConversation(id);
		} catch (error) {
			showError(error);
			return;
		}
		if (wasActive) {
			router.replace("/");
			onNavigate?.();
		}
	}

	const errorAlert = actionError ? (
		<p
			role="alert"
			className="mx-2 mb-1 shrink-0 text-xs text-muted-foreground"
		>
			{actionError}
		</p>
	) : null;

	if (collapsed) {
		return (
			<nav
				aria-label="Conversation history"
				data-testid="conversation-list"
				className="flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto px-2 py-2"
			>
				{errorAlert}
				{visible.length === 0 ? (
					<p className="sr-only">No conversations yet</p>
				) : (
					visible.map((conversation) => {
						const active = conversation.id === activeId;
						return (
							<button
								key={conversation.id}
								type="button"
								title={conversation.title}
								aria-label={conversation.title}
								aria-current={active ? "page" : undefined}
								onClick={() => {
									router.push(`/chat/${conversation.id}`);
									onNavigate?.();
								}}
								className={cn(
									"flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-sm font-medium transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30",
									active && "bg-muted text-foreground",
								)}
							>
								{conversation.title.trim().charAt(0).toUpperCase() || "•"}
							</button>
						);
					})
				)}
			</nav>
		);
	}

	return (
		<nav
			aria-label="Conversation history"
			data-testid="conversation-list"
			className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2 py-2"
		>
			{errorAlert}
			{visible.length === 0 ? (
				<p className="px-2 py-3 text-sm text-muted-foreground">
					No conversations yet
				</p>
			) : (
				<ul className="space-y-0.5">
					{visible.map((conversation) => {
						const active = conversation.id === activeId;

						if (confirmingDeleteId === conversation.id) {
							return (
								<li
									key={conversation.id}
									className="flex min-h-11 items-center gap-2 rounded-lg bg-red-500/10 px-2 py-1.5 text-sm text-red-700 dark:text-red-400"
								>
									<span className="min-w-0 flex-1 truncate">
										Delete this chat?
									</span>
									<button
										type="button"
										onClick={() => void handleDelete(conversation.id)}
										className="shrink-0 rounded-md px-2 py-1 font-medium text-red-700 hover:bg-red-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 dark:text-red-400"
									>
										Delete
									</button>
									<button
										type="button"
										onClick={() => setConfirmingDeleteId(null)}
										className="shrink-0 rounded-md px-2 py-1 text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30"
									>
										Cancel
									</button>
								</li>
							);
						}

						if (renamingId === conversation.id) {
							return (
								<li key={conversation.id}>
									<input
										type="text"
										aria-label="Conversation title"
										autoFocus
										value={renameValue}
										onChange={(e) => setRenameValue(e.target.value)}
										onKeyDown={(e) =>
											handleRenameKeyDown(e, conversation.id, conversation.title)
										}
										onBlur={() =>
											void commitRename(
												conversation.id,
												conversation.title,
											)
										}
										className="flex min-h-11 w-full items-center rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-foreground/30"
									/>
								</li>
							);
						}

						const archived = conversation.archivedAt != null;
						return (
							<li
								key={conversation.id}
								className="group flex min-h-11 items-center rounded-lg hover:bg-muted"
							>
								<button
									type="button"
									aria-current={active ? "page" : undefined}
									onClick={() => {
										router.push(`/chat/${conversation.id}`);
										onNavigate?.();
									}}
									className={cn(
										"flex min-w-0 flex-1 items-center rounded-lg px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30",
										active && "font-medium text-foreground",
									)}
								>
									<span className="truncate">{conversation.title}</span>
								</button>
								<DropdownMenu>
									<DropdownMenuTrigger asChild>
										<button
											type="button"
											aria-label={`More actions for ${conversation.title}`}
											title="More actions"
											className="mr-1 inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30 [&_svg]:size-4"
										>
											<MoreHorizontal />
										</button>
									</DropdownMenuTrigger>
									<DropdownMenuContent align="end" className="min-w-40">
										<DropdownMenuItem
											onSelect={() => {
												renameCommittedRef.current = false;
												setActionError(null);
												setRenameValue(conversation.title);
												setRenamingId(conversation.id);
											}}
										>
											Rename
										</DropdownMenuItem>
										<DropdownMenuItem
											onSelect={() =>
												void handleArchive(
													conversation.id,
													!archived,
												)
											}
										>
											{archived ? "Unarchive" : "Archive"}
										</DropdownMenuItem>
										<DropdownMenuItem
											className="text-red-700 dark:text-red-400"
											onSelect={() => {
												setActionError(null);
												setConfirmingDeleteId(conversation.id);
											}}
										>
											Delete
										</DropdownMenuItem>
									</DropdownMenuContent>
								</DropdownMenu>
							</li>
						);
					})}
				</ul>
			)}
		</nav>
	);
}
