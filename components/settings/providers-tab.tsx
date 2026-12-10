import type { ProviderInfo } from "@/lib/models-client";

/**
 * Providers tab (Task 10): read-only provider status from /api/models.
 * Keys are SERVER ENV ONLY — this tab never takes key input; it only
 * tells the user which env var to set on the server.
 */
const ENV_KEY_FALLBACK: Record<string, string> = {
	openrouter: "OPENROUTER_API_KEY",
	deepseek: "DEEPSEEK_API_KEY",
};

export interface ProvidersTabProps {
	providers: ProviderInfo[] | null;
	loadFailed: boolean;
}

export function ProvidersTab({ providers, loadFailed }: ProvidersTabProps) {
	return (
		<div className="space-y-4">
			<p className="text-sm text-muted-foreground">
				HIMAL AI runs at $0 on free tiers: only free models are enabled by
				default, and paid models stay off unless you opt in on the General
				tab. Free quotas are set by each provider and can change — the app
				never falls back to a paid model on its own.
			</p>

			{loadFailed ? (
				<p role="alert" className="text-sm text-foreground">
					Could not load provider status. Please try again later.
				</p>
			) : providers === null ? (
				<p className="text-sm text-muted-foreground">Loading providers…</p>
			) : providers.length === 0 ? (
				<p className="text-sm text-muted-foreground">
					No providers available.
				</p>
			) : (
				<ul className="space-y-3">
					{providers.map((provider) => {
						const envKey =
							provider.envKey ?? ENV_KEY_FALLBACK[provider.id];
						return (
							<li
								key={provider.id}
								className="rounded-lg border border-border p-4"
							>
								<div className="flex flex-wrap items-center gap-2">
									<span className="font-medium">{provider.name}</span>
									<span
										className={
											provider.configured
												? "rounded-full bg-green-500/15 px-2 py-0.5 text-[11px] font-semibold text-green-700 dark:text-green-400"
												: "rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground"
										}
									>
										{provider.configured
											? "Configured"
											: "Not configured"}
									</span>
								</div>
								{envKey ? (
									<p className="mt-2 text-sm text-muted-foreground">
										Set {envKey} in your server environment (Vercel env
										vars or .env.local on your laptop). Keys are never
										entered or stored in the app.
									</p>
								) : (
									<p className="mt-2 text-sm text-muted-foreground">
										This provider is not available in Phase 1.
									</p>
								)}
							</li>
						);
					})}
				</ul>
			)}
		</div>
	);
}
