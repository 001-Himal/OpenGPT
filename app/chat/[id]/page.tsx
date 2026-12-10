"use client";

import { useEffect } from "react";
import { useParams } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { Composer } from "@/components/chat/composer";
import { MessageList } from "@/components/chat/message-list";
import { ModelSelector } from "@/components/chat/model-selector";
import { AppShell } from "@/components/sidebar/app-shell";
import { useChatStore } from "@/stores/chat-store";

/**
 * Conversation route (Task 8): thread + composer mounted into the Task 7
 * slots; loads cached messages (then syncs) on mount / id change.
 */
export default function ChatPage() {
	const params = useParams();
	const id = typeof params.id === "string" ? params.id : undefined;
	const loadMessages = useChatStore((s) => s.loadMessages);

	useEffect(() => {
		if (id) void loadMessages(id);
	}, [id, loadMessages]);

	return (
		<AuthGuard>
			<AppShell
				activeConversationId={id}
				modelSlot={id ? <ModelSelector conversationId={id} /> : undefined}
			>
				<div className="flex h-full min-h-0 flex-1 flex-col">
					<main
						data-testid="thread-placeholder"
						className="flex min-h-0 flex-1 flex-col overflow-hidden"
					>
						{id ? <MessageList conversationId={id} /> : null}
					</main>
					<div data-testid="composer-slot">
						{id ? <Composer conversationId={id} /> : null}
					</div>
				</div>
			</AppShell>
		</AuthGuard>
	);
}
