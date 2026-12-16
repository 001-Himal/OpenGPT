"use client";

import {
	forwardRef,
	useEffect,
	useRef,
	type ButtonHTMLAttributes,
	type FormHTMLAttributes,
	type TextareaHTMLAttributes,
} from "react";
import { ArrowUp, Plus, Square } from "lucide-react";

import { VoiceWaveIcon } from "@/components/icons/chatgpt-icons";
import { cn } from "@/lib/utils";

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

/** Auto-growing textarea (grows to max-h-52, then scrolls internally). */
export const PromptInputTextarea = forwardRef<
	HTMLTextAreaElement,
	PromptInputTextareaProps
>(function PromptInputTextarea({ className, value, ...props }, ref) {
	const innerRef = useRef<HTMLTextAreaElement | null>(null);

	useEffect(() => {
		const el = innerRef.current;
		if (!el) return;
		el.style.height = "auto";
		el.style.height = `${Math.min(el.scrollHeight, 208)}px`;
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
				"max-h-52 min-w-0 w-full resize-none overflow-y-auto bg-transparent px-1 py-1.5 text-[15px] leading-6 text-foreground placeholder:text-muted-foreground focus:outline-none",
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
	/** When true and input is empty, renders the ChatGPT blue Voice button. */
	voiceFallback?: boolean;
	onVoiceClick?: () => void;
}

export function PromptInputSubmit({
	status = "ready",
	onStop,
	voiceFallback = false,
	onVoiceClick,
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
					"inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground text-background transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/40 [&_svg]:size-3.5",
					className,
				)}
				{...props}
			>
				{children ?? <Square className="fill-current" aria-hidden="true" />}
			</button>
		);
	}
	if (voiceFallback && disabled) {
		return (
			<button
				type="button"
				onClick={onVoiceClick}
				aria-label="Use voice mode"
				title="Use voice mode"
				className={cn(
					"inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-[#2563eb] text-white transition-colors hover:bg-[#1d4ed8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60",
					className,
				)}
			>
				<VoiceWaveIcon className="size-4" />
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
				"inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground text-background transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/40 disabled:pointer-events-none disabled:opacity-30 [&_svg]:size-4",
				className,
			)}
			{...props}
		>
			{children ?? <ArrowUp strokeWidth={2.25} aria-hidden="true" />}
		</button>
	);
}

export interface PromptInputActionAddAttachmentsProps
	extends ButtonHTMLAttributes<HTMLButtonElement> {}

export function PromptInputActionAddAttachments({
	className,
	title = "Add photos and files",
	"aria-label": ariaLabel = "Add photos and files",
	children,
	...props
}: PromptInputActionAddAttachmentsProps) {
	return (
		<button
			type="button"
			title={title}
			aria-label={ariaLabel}
			className={cn(
				"inline-flex size-8 shrink-0 items-center justify-center rounded-full text-foreground/80 transition-colors hover:bg-white/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30 [&_svg]:size-[18px]",
				className,
			)}
			{...props}
		>
			{children ?? <Plus aria-hidden="true" />}
		</button>
	);
}
