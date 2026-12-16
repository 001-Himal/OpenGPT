import { forwardRef, type HTMLAttributes } from "react";

import { cn } from "@/lib/utils";

/**
 * Hand-vendored minimal equivalents of the Vercel AI Elements
 * `Conversation` primitives (Task 8 brief fallback — see
 * task-8-report.md). Official Conversation/StickToBottom own the scroll
 * behavior; here the scroll container is a plain ref-forwarded div and
 * `MessageList` implements the brief's near-bottom auto-scroll rule.
 */
export const Conversation = forwardRef<
	HTMLDivElement,
	HTMLAttributes<HTMLDivElement>
>(function Conversation({ className, children, ...props }, ref) {
	return (
		<div
			ref={ref}
			className={cn("min-h-0 overflow-y-auto", className)}
			{...props}
		>
			{children}
		</div>
	);
});

export interface ConversationContentProps
	extends HTMLAttributes<HTMLDivElement> {}

/** Centered thread column (max-w-3xl) inside the Conversation scroller. */
export const ConversationContent = forwardRef<
	HTMLDivElement,
	ConversationContentProps
>(function ConversationContent({ className, children, ...props }, ref) {
	return (
		<div
			ref={ref}
			className={cn(
				"mx-auto flex w-full max-w-3xl min-w-0 flex-col gap-6 px-4 py-6",
				className,
			)}
			{...props}
		>
			{children}
		</div>
	);
});
