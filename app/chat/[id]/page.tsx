"use client";

import { useParams } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { AppShell } from "@/components/sidebar/app-shell";

/**
 * Conversation route (Task 7 shell): auth-gated placeholder structure —
 * Task 8 mounts thread + composer into thread-placeholder / composer-slot.
 */
export default function ChatPage() {
	const params = useParams();
	const id = typeof params.id === "string" ? params.id : undefined;

	return (
		<AuthGuard>
			<AppShell activeConversationId={id}>
				<div className="flex h-full min-h-0 flex-1 flex-col">
					<main
						data-testid="thread-placeholder"
						className="min-h-0 flex-1 overflow-y-auto"
					/>
					<div data-testid="composer-slot" />
				</div>
			</AppShell>
		</AuthGuard>
	);
}
