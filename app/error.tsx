"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { exportMyData } from "@/lib/data/download-export";
import { Button } from "@/components/ui/button";

/**
 * Root error boundary (Task 10): friendly recovery actions instead of a
 * dead-end crash screen — retry the segment, go back to chats, or export
 * the account data before leaving. The export action hides itself if
 * the export fetch fails. `error.message` renders as a React text node
 * (escaped) — never as HTML.
 */
export default function ErrorPage({
	error,
	reset,
}: {
	error: Error & { digest?: string };
	reset: () => void;
}) {
	const router = useRouter();
	const [showExport, setShowExport] = useState(true);

	async function handleExport(): Promise<void> {
		const ok = await exportMyData();
		if (!ok) setShowExport(false);
	}

	return (
		<main className="flex min-h-dvh items-center justify-center bg-background px-4 text-foreground">
			<div className="w-full max-w-md text-center">
				<h1 className="text-2xl font-bold tracking-tight">
					Something went wrong
				</h1>
				<p className="mt-3 break-words text-sm text-muted-foreground">
					{error.message || "An unexpected error occurred."}
				</p>
				<div className="mt-6 flex flex-wrap items-center justify-center gap-2">
					<Button type="button" onClick={() => reset()}>
						Try again
					</Button>
					<Button
						type="button"
						variant="outline"
						onClick={() => router.push("/")}
					>
						Go to chats
					</Button>
					{showExport ? (
						<Button
							type="button"
							variant="secondary"
							onClick={() => void handleExport()}
						>
							Export my data
						</Button>
					) : null}
				</div>
			</div>
		</main>
	);
}
