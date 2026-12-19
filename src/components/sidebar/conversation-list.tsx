"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import {
	Archive,
	Check,
	CheckSquare,
	FolderInput,
	MoreHorizontal,
	Pencil,
	Pin,
	PinOff,
	Trash2,
	X,
} from "lucide-react";

import { ShareUpIcon } from "@/components/icons/chatgpt-icons";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/stores/chat-store";
import { useUiStore } from "@/stores/ui-store";
import type { Conversation } from "@/types/index";

export interface ConversationListProps {
	activeConversationId?: string;
	/** Called after navigation (e.g. mobile drawer closes itself). */
	onNavigate?: () => void;
	/** Collapsed desktop sidebar: icon-only initial buttons. */
	collapsed?: boolean;
}

export function ConversationList({
	activeConversationId,
	onNavigate,
	collapsed = false,
}: ConversationListProps) {
	const conversations = useChatStore((s) => s.conversations);
	const projects = useChatStore((s) => s.projects);
	const renameConversation = useChatStore((s) => s.renameConversation);
	const pinConversation = useChatStore((s) => s.pinConversation);
	const setConversationProject = useChatStore(
		(s) => s.setConversationProject,
	);
	const archiveConversation = useChatStore((s) => s.archiveConversation);
	const deleteConversation = useChatStore((s) => s.deleteConversation);
	const setActiveView = useUiStore((s) => s.setActiveView);
	const setActiveConversationId = useUiStore((s) => s.setActiveConversationId);
	const storeActiveId = useUiStore((s) => s.activeConversationId);
	const setShareConversationId = useUiStore((s) => s.setShareConversationId);
	const unreadIds = useUiStore((s) => s.unreadConversationIds);
	const streamingConvId = useChatStore((s) => s.streaming?.conversationId ?? null);

	const [renamingId, setRenamingId] = useState<string | null>(null);
	const [renameValue, setRenameValue] = useState("");
	const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(
		null,
	);
	const [selectMode, setSelectMode] = useState(false);
	const [selectedIds, setSelectedIds] = useState<string[]>([]);
	const [confirmingBulkDelete, setConfirmingBulkDelete] = useState(false);
	const [bulkDeleting, setBulkDeleting] = useState(false);
	const [actionError, setActionError] = useState<string | null>(null);
	const renameCommittedRef = useRef(false);

	const activeId = activeConversationId ?? storeActiveId ?? undefined;

	const visible = [...conversations]
		.filter(
			(c) =>
				c.archivedAt == null &&
				!(c.messageCount === 0 && c.title === "New chat" && c.id !== activeId),
		)
		.sort(
			(a, b) =>
				(b.lastMessageAt ?? b.updatedAt) -
				(a.lastMessageAt ?? a.updatedAt),
		);

	const pinnedItems = visible.filter((c) => c.pinned);
	const recentItems = visible.filter((c) => !c.pinned);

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

	function enterSelectMode(initialId: string): void {
		setConfirmingDeleteId(null);
		setConfirmingBulkDelete(false);
		setActionError(null);
		setSelectMode(true);
		setSelectedIds([initialId]);
	}

	function exitSelectMode(): void {
		setSelectMode(false);
		setSelectedIds([]);
		setConfirmingBulkDelete(false);
	}

	function toggleSelected(id: string): void {
		setConfirmingBulkDelete(false);
		setSelectedIds((prev) =>
			prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
		);
	}

	function toggleSelectAll(): void {
		setConfirmingBulkDelete(false);
		const allVisibleIds = visible.map((c) => c.id);
		if (
			allVisibleIds.length > 0 &&
			allVisibleIds.every((id) => selectedIds.includes(id))
		) {
			setSelectedIds([]);
		} else {
			setSelectedIds(allVisibleIds);
		}
	}

	async function handleBulkDelete(): Promise<void> {
		if (selectedIds.length === 0 || bulkDeleting) return;
		const idsToDelete = [...selectedIds];
		const deletedActive = Boolean(activeId && idsToDelete.includes(activeId));
		setBulkDeleting(true);
		setConfirmingBulkDelete(false);
		setActionError(null);
		try {
			for (const id of idsToDelete) {
				await deleteConversation(id);
			}
			exitSelectMode();
			if (deletedActive) {
				setActiveConversationId(null);
				onNavigate?.();
			}
		} catch (error) {
			showError(error);
		} finally {
			setBulkDeleting(false);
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
			setActiveConversationId(null);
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
		const hasUnread = visible.some(
			(c) =>
				c.id !== activeId &&
				(unreadIds.includes(c.id) || streamingConvId === c.id),
		);
		return (
			<nav
				aria-label="Conversation history"
				data-testid="conversation-list"
				className="flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto px-1.5 py-2"
			>
				{errorAlert}
				{hasUnread ? (
					<span
						aria-label="Updated chats available"
						title="Updated chats"
						className="mt-1 size-2 rounded-full bg-emerald-500"
					/>
				) : null}
				{visible.length === 0 ? (
					<p className="sr-only">No conversations yet</p>
				) : null}
			</nav>
		);
	}

	function renderRow(conversation: Conversation) {
		const active = conversation.id === activeId;
		const isUnread = !active && unreadIds.includes(conversation.id);
		const isBackgroundStreaming = !active && streamingConvId === conversation.id;

		if (confirmingDeleteId === conversation.id) {
			return (
				<li
					key={conversation.id}
					className="flex min-h-9 items-center gap-1.5 rounded-lg bg-red-500/10 px-2.5 py-1.5 text-[13px] text-red-600 dark:text-red-400"
				>
					<span className="min-w-0 flex-1 truncate">
						Delete this chat?
					</span>
					<button
						type="button"
						onClick={() => void handleDelete(conversation.id)}
						className="shrink-0 rounded-md px-2 py-0.5 font-medium text-red-600 hover:bg-red-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 dark:text-red-400"
					>
						Delete
					</button>
					<button
						type="button"
						onClick={() => setConfirmingDeleteId(null)}
						className="shrink-0 rounded-md px-1.5 py-0.5 text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30"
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
							void commitRename(conversation.id, conversation.title)
						}
						className="flex h-9 w-full items-center rounded-lg border border-border bg-background px-2.5 py-1 text-[13.5px] outline-none focus-visible:ring-2 focus-visible:ring-foreground/30"
					/>
				</li>
			);
		}

		const archived = conversation.archivedAt != null;
		const isSelected = selectMode && selectedIds.includes(conversation.id);
		if (selectMode) {
			return (
				<li
					key={conversation.id}
					className={cn(
						"flex h-9 items-center rounded-lg transition-colors",
						isSelected
							? "bg-[var(--sidebar-active)] text-foreground"
							: "text-sidebar-foreground/90 hover:bg-[var(--sidebar-hover)] hover:text-foreground",
					)}
				>
					<button
						type="button"
						aria-pressed={isSelected}
						onClick={() => toggleSelected(conversation.id)}
						className="flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 text-left text-[13.5px] leading-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30"
					>
						<span
							className={cn(
								"inline-flex size-4 shrink-0 items-center justify-center rounded border transition-colors",
								isSelected
									? "border-foreground bg-foreground text-background"
									: "border-muted-foreground/50 bg-transparent",
							)}
						>
							{isSelected ? <Check className="size-3" strokeWidth={2.75} /> : null}
						</span>
						<span className="truncate">{conversation.title}</span>
					</button>
				</li>
			);
		}
		return (
			<li
				key={conversation.id}
				className={cn(
					"group relative flex h-9 items-center rounded-lg transition-colors",
					active
						? "bg-[var(--sidebar-active)] text-foreground"
						: "text-sidebar-foreground/90 hover:bg-[var(--sidebar-hover)] hover:text-foreground",
				)}
			>
				<button
					type="button"
					aria-current={active ? "page" : undefined}
					onClick={() => {
						setActiveConversationId(conversation.id);
						onNavigate?.();
					}}
					className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 text-left text-[13.5px] leading-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30"
				>
					{isUnread || isBackgroundStreaming ? (
						<span
							aria-label={isBackgroundStreaming ? "Generating response" : "Updated chat"}
							title={isBackgroundStreaming ? "Generating…" : "New reply"}
							className={cn(
								"size-2 shrink-0 rounded-full bg-emerald-500",
								isBackgroundStreaming && "animate-pulse",
							)}
						/>
					) : null}
					<span
						className={cn(
							"truncate",
							(isUnread || isBackgroundStreaming) && "font-medium text-foreground",
						)}
					>
						{conversation.title}
					</span>
				</button>
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<button
							type="button"
							aria-label={`More actions for ${conversation.title}`}
							title="More actions"
							className={cn(
								"mr-1 inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-opacity hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30 [&_svg]:size-4",
								active
									? "opacity-100"
									: "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100",
							)}
						>
							<MoreHorizontal />
						</button>
					</DropdownMenuTrigger>
					<DropdownMenuContent
						align="end"
						className="min-w-44 rounded-xl border-[var(--popover-border)] bg-[var(--surface-popover)] p-1.5 shadow-xl"
					>
						<DropdownMenuItem
							className="rounded-lg px-2.5 py-2 text-[13px]"
							onSelect={() => setShareConversationId(conversation.id)}
						>
							<ShareUpIcon className="mr-2 size-4" />
							Share
						</DropdownMenuItem>
						<DropdownMenuItem
							className="rounded-lg px-2.5 py-2 text-[13px]"
							onSelect={() => {
								renameCommittedRef.current = false;
								setActionError(null);
								setRenameValue(conversation.title);
								setRenamingId(conversation.id);
							}}
						>
							<Pencil className="mr-2 size-4" />
							Rename
						</DropdownMenuItem>
						<DropdownMenuItem
							className="rounded-lg px-2.5 py-2 text-[13px]"
							onSelect={() => enterSelectMode(conversation.id)}
						>
							<CheckSquare className="mr-2 size-4" />
							Select chats
						</DropdownMenuItem>
						<DropdownMenuItem
							className="rounded-lg px-2.5 py-2 text-[13px]"
							onSelect={() =>
								void pinConversation(conversation.id, !conversation.pinned)
							}
						>
							{conversation.pinned ? (
								<>
									<PinOff className="mr-2 size-4" />
									Unpin chat
								</>
							) : (
								<>
									<Pin className="mr-2 size-4" />
									Pin chat
								</>
							)}
						</DropdownMenuItem>
						{projects.length > 0 ? (
							<DropdownMenuSub>
								<DropdownMenuSubTrigger className="rounded-lg px-2.5 py-2 text-[13px]">
									<FolderInput className="mr-2 size-4" />
									Move to project
								</DropdownMenuSubTrigger>
								<DropdownMenuSubContent className="min-w-40 rounded-xl border-[var(--popover-border)] bg-[var(--surface-popover)] p-1.5">
									{conversation.projectId ? (
										<DropdownMenuItem
											className="rounded-lg px-2.5 py-1.5 text-[13px]"
											onSelect={() =>
												void setConversationProject(conversation.id, null)
											}
										>
											Remove from project
										</DropdownMenuItem>
									) : null}
									{projects.map((p) => (
										<DropdownMenuItem
											key={p.id}
											className="rounded-lg px-2.5 py-1.5 text-[13px]"
											onSelect={() =>
												void setConversationProject(conversation.id, p.id)
											}
										>
											<span
												className="mr-2 inline-block size-2 rounded-full"
												style={{ backgroundColor: p.color ?? "#3b82f6" }}
											/>
											<span className="truncate">{p.name}</span>
										</DropdownMenuItem>
									))}
								</DropdownMenuSubContent>
							</DropdownMenuSub>
						) : null}
						<DropdownMenuItem
							className="rounded-lg px-2.5 py-2 text-[13px]"
							onSelect={() =>
								void handleArchive(conversation.id, !archived)
							}
						>
							<Archive className="mr-2 size-4" />
							{archived ? "Unarchive" : "Archive"}
						</DropdownMenuItem>
						<DropdownMenuSeparator className="my-1" />
						<DropdownMenuItem
							className="rounded-lg px-2.5 py-2 text-[13px] text-red-600 focus:text-red-600 dark:text-red-400 dark:focus:text-red-400"
							onSelect={() => {
								setActionError(null);
								setConfirmingDeleteId(conversation.id);
							}}
						>
							<Trash2 className="mr-2 size-4" />
							Delete
						</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
			</li>
		);
	}

	const allSelected =
		visible.length > 0 && visible.every((c) => selectedIds.includes(c.id));

	return (
		<nav
			aria-label="Conversation history"
			data-testid="conversation-list"
			className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-2"
		>
			{selectMode ? (
				<div className="sticky top-0 z-10 mb-1.5 flex items-center justify-between gap-1 rounded-xl border border-border bg-[var(--surface-popover)] px-2 py-1.5 shadow-sm">
					{confirmingBulkDelete ? (
						<>
							<span className="truncate text-[12px] font-medium text-red-500">
								Delete {selectedIds.length}?
							</span>
							<div className="flex shrink-0 items-center gap-1">
								<button
									type="button"
									disabled={bulkDeleting}
									onClick={() => void handleBulkDelete()}
									className="rounded-md bg-red-500 px-2 py-0.5 text-[11.5px] font-medium text-white hover:bg-red-600 disabled:opacity-50"
								>
									{bulkDeleting ? "…" : "Delete"}
								</button>
								<button
									type="button"
									onClick={() => setConfirmingBulkDelete(false)}
									className="rounded-md px-1.5 py-0.5 text-[11.5px] text-muted-foreground hover:bg-muted"
								>
									Cancel
								</button>
							</div>
						</>
					) : (
						<>
							<button
								type="button"
								onClick={toggleSelectAll}
								className="rounded-md px-1.5 py-0.5 text-[12px] font-medium text-foreground hover:bg-[var(--sidebar-hover)]"
							>
								{allSelected ? "None" : "All"} ({selectedIds.length})
							</button>
							<div className="flex shrink-0 items-center gap-1">
								<button
									type="button"
									disabled={selectedIds.length === 0 || bulkDeleting}
									onClick={() => setConfirmingBulkDelete(true)}
									className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[12px] font-medium text-red-500 hover:bg-red-500/10 disabled:opacity-40"
								>
									<Trash2 className="size-3.5" />
									Delete
								</button>
								<button
									type="button"
									onClick={exitSelectMode}
									aria-label="Exit select mode"
									title="Done"
									className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-[var(--sidebar-hover)] hover:text-foreground"
								>
									<X className="size-3.5" />
								</button>
							</div>
						</>
					)}
				</div>
			) : null}
			{errorAlert}
			{pinnedItems.length > 0 ? (
				<div className="mb-3">
					<p className="px-2.5 pb-1 pt-2 text-[11px] font-medium text-muted-foreground">
						Pinned
					</p>
					<ul className="space-y-0.5">{pinnedItems.map(renderRow)}</ul>
				</div>
			) : null}

			<div>
				<p className="px-2.5 pb-1 pt-2 text-[11px] font-medium text-muted-foreground">
					Recents
				</p>
				{visible.length === 0 ? (
					<p className="px-2.5 py-2 text-[13px] text-muted-foreground">
						No conversations yet
					</p>
				) : (
					<ul className="space-y-0.5">{recentItems.map(renderRow)}</ul>
				)}
			</div>
		</nav>
	);
}
