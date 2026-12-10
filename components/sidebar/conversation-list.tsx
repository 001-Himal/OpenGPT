"use client";

import { usePathname, useRouter } from "next/navigation";

import { useChatStore } from "@/stores/chat-store";
import { cn } from "@/lib/utils";

export interface ConversationListProps {
	activeConversationId?: string;
	/** Called after navigation (e.g. mobile drawer closes itself). */
	onNavigate?: () => void;
	/** Collapsed desktop sidebar: icon-only initial buttons. */
	collapsed?: boolean;
}

/**
 * Read-only conversation history (Task 7 brief; CRUD actions are Task 9).
 * Active = prop match or `/chat/<id>` pathname match. No search.
 */
export function ConversationList({
	activeConversationId,
	onNavigate,
	collapsed = false,
}: ConversationListProps) {
	const router = useRouter();
	const pathname = usePathname();
	const conversations = useChatStore((s) => s.conversations);

	const pathnameId =
		pathname && pathname.startsWith("/chat/")
			? pathname.slice("/chat/".length).split("/")[0]
			: undefined;
	const activeId = activeConversationId ?? pathnameId;

	if (collapsed) {
		return (
			<nav
				aria-label="Conversation history"
				data-testid="conversation-list"
				className="flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto px-2 py-2"
			>
				{conversations.length === 0 ? (
					<p className="sr-only">No conversations yet</p>
				) : (
					conversations.map((conversation) => {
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
			className="min-h-0 flex-1 overflow-y-auto px-2 py-2"
		>
			{conversations.length === 0 ? (
				<p className="px-2 py-3 text-sm text-muted-foreground">
					No conversations yet
				</p>
			) : (
				<ul className="space-y-0.5">
					{conversations.map((conversation) => {
						const active = conversation.id === activeId;
						return (
							<li key={conversation.id}>
								<button
									type="button"
									aria-current={active ? "page" : undefined}
									onClick={() => {
										router.push(`/chat/${conversation.id}`);
										onNavigate?.();
									}}
									className={cn(
										"flex min-h-11 w-full items-center rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30",
										active && "bg-muted font-medium text-foreground",
									)}
								>
									<span className="truncate">{conversation.title}</span>
								</button>
							</li>
						);
					})}
				</ul>
			)}
		</nav>
	);
}
