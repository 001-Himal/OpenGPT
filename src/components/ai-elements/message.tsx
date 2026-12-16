import type { ButtonHTMLAttributes, HTMLAttributes } from "react";

import { cn } from "@/lib/utils";

/**
 * Hand-vendored minimal equivalents of the Vercel AI Elements `Message`
 * primitives (Task 8 brief fallback — see task-8-report.md). Same names
 * and core props (`from` on Message); `MessageAction` renders a native
 * titled button instead of the official Tooltip+Button combo, and
 * `MessageContent` styling is supplied by the caller (MessageItem).
 */

export type MessageFrom = "user" | "assistant" | "system";

export interface MessageProps extends HTMLAttributes<HTMLDivElement> {
	from: MessageFrom;
}

export function Message({ from, className, children, ...props }: MessageProps) {
	return (
		<div
			className={cn(
				"group flex w-full min-w-0",
				from === "user" ? "justify-end" : "justify-start",
				className,
			)}
			{...props}
		>
			{children}
		</div>
	);
}

export interface MessageContentProps extends HTMLAttributes<HTMLDivElement> {}

export function MessageContent({
	className,
	children,
	...props
}: MessageContentProps) {
	return (
		<div className={cn("min-w-0 max-w-full", className)} {...props}>
			{children}
		</div>
	);
}

export interface MessageActionsProps extends HTMLAttributes<HTMLDivElement> {}

/** Row of small icon actions under a message (hover/focus reveal). */
export function MessageActions({
	className,
	children,
	...props
}: MessageActionsProps) {
	return (
		<div className={cn("flex items-center gap-1", className)} {...props}>
			{children}
		</div>
	);
}

export interface MessageActionProps
	extends ButtonHTMLAttributes<HTMLButtonElement> {}

/** Single icon action button (aria-label + title are caller-supplied). */
export function MessageAction({
	className,
	type = "button",
	children,
	...props
}: MessageActionProps) {
	return (
		<button
			type={type}
			className={cn(
				"inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30 [&_svg]:size-4",
				className,
			)}
			{...props}
		>
			{children}
		</button>
	);
}
