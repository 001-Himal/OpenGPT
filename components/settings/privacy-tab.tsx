/**
 * Privacy tab (Task 10): static plain-language $0 disclosures. No
 * interactive data collection — keep this copy accurate as hosting
 * changes land (R2 attachments ship in a later phase).
 */
export function PrivacyTab() {
	return (
		<div className="space-y-4 text-sm leading-6 text-foreground">
			<section>
				<h2 className="font-semibold">Where your data lives</h2>
				<ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
					<li>
						Your Neon database is the source of truth — conversations,
						messages, projects and settings live there.
					</li>
					<li>
						This device keeps a local cache (browser storage) so the app
						paints fast and works offline; it syncs with Neon.
					</li>
					<li>Vercel hosts the app itself.</li>
					<li>
						When attachments ship, file bytes will be stored in
						Cloudflare R2; the database only keeps references.
					</li>
				</ul>
			</section>

			<section>
				<h2 className="font-semibold">When you chat</h2>
				<p className="mt-2 text-muted-foreground">
					When you chat, your prompt (and attachments) are sent to the AI
					provider you selected — that provider processes them to reply.
				</p>
			</section>

			<section>
				<h2 className="font-semibold">Running at $0</h2>
				<p className="mt-2 text-muted-foreground">
					HIMAL AI is designed to cost nothing to run: Vercel Hobby
					(personal use), Neon free limits, and free-tier models only by
					default. There is no paid fallback — if a free quota runs out,
					you will see an error rather than a charge.
				</p>
			</section>

			<section>
				<h2 className="font-semibold">Your control</h2>
				<p className="mt-2 text-muted-foreground">
					Export anytime; deleting your data here removes it from the
					database.
				</p>
			</section>
		</div>
	);
}
