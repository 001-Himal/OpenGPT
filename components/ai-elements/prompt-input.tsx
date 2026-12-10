"use client";

import {
	forwardRef,
	useEffect,
	useRef,
	type ButtonHTMLAttributes,
	type FormHTMLAttributes,
	type TextareaHTMLAttributes,
} from "react";
import { ArrowUp, Paperclip, Square } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Hand-vendored minimal equivalents of the Vercel AI Elements
 * `PromptInput` primitives (Task 8 brief fallback — see
 * task-8-report.md). Same component names/core props; unlike the
 * official context-driven suite these are controlled by the caller
 * (Composer), which owns send/stop state from the chat store.
 */

export interface PromptInputProps extends FormHTMLAttributes<HTMLFormElement> {}

export const PromptInput = forwardRef<HTMLFormElement, PromptInputProps>(
	function PromptInput({ className, children, ...props }, ref) {
		return (
			<form ref={ref} className={cn(className)} {...props}>
				{children}
			</form>
		);
	},
);

export interface PromptInputTextareaProps
	extends TextareaHTMLAttributes<HTMLTextAreaElement> {
	value: string;
}

/** Auto-growing textarea (grows to max-h-48, then scrolls internally). */
export const PromptInputTextarea = forwardRef<
	HTMLTextAreaElement,
	PromptInputTextareaProps
>(function PromptInputTextarea({ className, value, ...props }, ref) {
	const innerRef = useRef<HTMLTextAreaElement | null>(null);

	useEffect(() => {
		const el = innerRef.current;
		if (!el) return;
		el.style.height = "auto";
		el.style.height = `${Math.min(el.scrollHeight, 192)}px`;
	}, [value]);

	const setRefs = (node: HTMLTextAreaElement | null) => {
		innerRef.current = node;
		if (typeof ref === "function") ref(node);
		else if (ref) (ref as React.RefObject<HTMLTextAreaElement | null>).current = node;
	};

	return (
		<textarea
			ref={setRefs}
			value={value}
			rows={1}
			className={cn(
				"max-h-48 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent px-2 py-2 text-[15px] leading-6 text-foreground placeholder:text-muted-foreground focus:outline-none",
				className,
			)}
			{...props}
		/>
	);
});

export type PromptInputSubmitStatus = "ready" | "submitted" | "streaming" | "error";

export interface PromptInputSubmitProps
	extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type"> {
	status?: PromptInputSubmitStatus;
	/** Called instead of submit while `status === "streaming"`. */
	onStop?: () => void;
}

export function PromptInputSubmit({
	status = "ready",
	onStop,
	disabled,
	className,
	children,
	"aria-label": ariaLabel,
	...props
}: PromptInputSubmitProps) {
	if (status === "streaming") {
		return (
			<button
				type="button"
				onClick={onStop}
				aria-label={ariaLabel ?? "Stop generating"}
				title="Stop generating"
				className={cn(
					"inline-flex size-9 shrink-0 items-center justify-center self-end rounded-full bg-foreground text-background transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/40 [&_svg]:size-4",
					className,
				)}
				{...props}
			>
				{children ?? <Square className="fill-current" aria-hidden="true" />}
			</button>
		);
	}
	return (
		<button
			type="submit"
			disabled={disabled}
			aria-label={ariaLabel ?? "Send message"}
			title="Send message"
			className={cn(
				"inline-flex size-9 shrink-0 items-center justify-center self-end rounded-full bg-foreground text-background transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/40 disabled:pointer-events-none disabled:opacity-30 [&_svg]:size-4",
				className,
			)}
			{...props}
		>
			{children ?? <ArrowUp aria-hidden="true" />}
		</button>
	);
}

export interface PromptInputActionAddAttachmentsProps
	extends ButtonHTMLAttributes<HTMLButtonElement> {}

/** Disabled attach placeholder (attachments land in a later phase). */
export function PromptInputActionAddAttachments({
	className,
	title = "Attachments coming soon",
	"aria-label": ariaLabel = "Attachments coming soon",
	children,
	...props
}: PromptInputActionAddAttachmentsProps) {
	return (
		<button
			type="button"
			disabled
			title={title}
			aria-label={ariaLabel}
			className={cn(
				"inline-flex size-9 shrink-0 items-center justify-center self-end rounded-full text-muted-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4",
				className,
			)}
			{...props}
		>
			{children ?? <Paperclip aria-hidden="true" />}
		</button>
	);
}
