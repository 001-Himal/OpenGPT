"use client";

import { AuthGuard } from "@/components/auth-guard";
import { ModelSelector } from "@/components/chat/model-selector";
import { AppShell } from "@/components/sidebar/app-shell";

/**
 * Home (Task 7): auth-gated shell with a centered placeholder.
 * Task 8 replaces the placeholder with thread + composer.
 * Task 9 mounts the default-mode ModelSelector in the shell header.
 */
export default function Home() {
	return (
		<AuthGuard>
			<AppShell modelSlot={<ModelSelector />}>
				<main className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-4">
					<div className="text-center">
						<h1 className="text-2xl font-bold tracking-tight">HIMAL AI</h1>
						<p className="mt-2 text-sm text-muted-foreground">
							Start a new conversation
						</p>
					</div>
				</main>
			</AppShell>
		</AuthGuard>
	);
}
