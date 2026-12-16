export function PrivacyTab() {
	return (
		<div className="space-y-4 text-sm leading-6 text-foreground">
			<section>
				<h2 className="font-semibold">100% Local Windows App</h2>
				<ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
					<li>
						All conversations, projects, memories, attachments and settings
						live strictly on this Windows machine in SQLite (
						<code className="rounded bg-muted px-1 py-0.5 text-xs">
							%APPDATA%\himal-ai\himal.db
						</code>
						).
					</li>
					<li>No cloud server, no user accounts, no telemetry, no analytics.</li>
				</ul>
			</section>

			<section>
				<h2 className="font-semibold">When you chat</h2>
				<p className="mt-2 text-muted-foreground">
					When you choose a local model (Ollama / LM Studio via OpenCode),
					100% of inference stays on localhost. When you choose a hosted
					provider configured in OpenCode, your prompt is sent only to that
					selected provider.
				</p>
			</section>

			<section>
				<h2 className="font-semibold">Your control</h2>
				<p className="mt-2 text-muted-foreground">
					Export JSON or Markdown anytime, use Temporary Chat for zero-history
					queries, or wipe all local data in Data Controls.
				</p>
			</section>
		</div>
	);
}
