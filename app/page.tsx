import { AuthGuard } from "@/components/auth-guard";
import { AppShell } from "@/components/sidebar/app-shell";

/**
 * Home (Task 7): auth-gated shell with a centered placeholder.
 * Task 8 replaces the placeholder with thread + composer.
 */
export default function Home() {
	return (
		<AuthGuard>
			<AppShell>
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
