"use client";

import {
	useEffect,
	useRef,
	useState,
	type FormEvent,
	type KeyboardEvent,
} from "react";
import { X } from "lucide-react";

import {
	PromptInput,
	PromptInputActionAddAttachments,
	PromptInputSubmit,
	PromptInputTextarea,
} from "@/components/ai-elements/prompt-input";
import { useChatStore } from "@/stores/chat-store";
import { useSettingsStore } from "@/stores/settings-store";

export interface ComposerProps {
	conversationId: string;
}

/**
 * Pill composer (Task 8 brief): disabled attach placeholder, auto-growing
 * textarea ("Message HIMAL AI"), Send/Stop swap while streaming, and the
 * stream-error banner above it. Enter behaviour follows
 * `settings.enterToSend` (default true): Enter sends, Shift+Enter breaks;
 * when false, Cmd/Ctrl+Enter sends.
 *
 * The shipped store has no dismiss action, so the
 * banner dismiss is local state keyed by conversation+code. The key is
 * reset whenever the user sends again and whenever the store's
 * streamError transitions to null, so every NEW error occurrence (even an
 * identical conversation+code) re-shows the banner — no store changes.
 */
export function Composer({ conversationId }: ComposerProps) {
	const sendMessage = useChatStore((s) => s.sendMessage);
	const stopStreaming = useChatStore((s) => s.stopStreaming);
	const streaming = useChatStore((s) => s.streaming);
	const streamError = useChatStore((s) => s.streamError);
	const queuedIds = useChatStore((s) => s.queuedIds);
	const conversationMessages = useChatStore(
		(s) => s.messagesById[conversationId],
	);
	const enterToSend = useSettingsStore((s) => s.settings?.enterToSend ?? true);
	const hasQueuedUserMessage = (conversationMessages ?? []).some(
		(m) => m.role === "user" && queuedIds.includes(m.id),
	);

	const [text, setText] = useState("");
	const [dismissedKey, setDismissedKey] = useState<string | null>(null);

	const isStreaming = streaming?.conversationId === conversationId;
	const errorKey =
		streamError?.conversationId === conversationId
			? `${conversationId}:${streamError.code}`
			: null;
	const showError = errorKey !== null && dismissedKey !== errorKey;

	// A cleared error ends the dismissal: the next occurrence (even with
	// the same conversation+code key) must show again.
	const prevStreamErrorRef = useRef(streamError);
	useEffect(() => {
		const prev = prevStreamErrorRef.current;
		prevStreamErrorRef.current = streamError;
		if (prev !== null && streamError === null) {
			setDismissedKey(null);
		}
	}, [streamError]);
	const errorMessage =
		streamError?.code === "rate_limited"
			? "Free model quota reached — wait a moment or switch model."
			: "Something went wrong sending your message. Please try again.";

	const handleSend = () => {
		const trimmed = text.trim();
		if (!trimmed || isStreaming) return;
		setText("");
		// Sending again starts a fresh error cycle: undismiss any banner.
		setDismissedKey(null);
		void sendMessage(conversationId, trimmed);
	};

	const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		handleSend();
	};

	const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
		// IME composition: Enter confirms the composition, never sends.
		if (event.nativeEvent.isComposing) return;
		if (event.key !== "Enter") return;
		if (enterToSend) {
			if (!event.shiftKey) {
				event.preventDefault();
				handleSend();
			}
		} else if (event.metaKey || event.ctrlKey) {
			event.preventDefault();
			handleSend();
		}
	};

	return (
		<div
			className="px-3 pt-2 sm:px-4"
			style={{
				paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))",
			}}
		>
			{showError ? (
				<div
					role="alert"
					data-testid="stream-error-banner"
					className="mx-auto mb-2 flex w-full max-w-3xl items-center justify-between gap-3 rounded-xl border border-border bg-muted px-4 py-3 text-sm text-foreground"
				>
					<p>{errorMessage}</p>
					<button
						type="button"
						aria-label="Dismiss"
						title="Dismiss"
						onClick={() => setDismissedKey(errorKey)}
						className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30 [&_svg]:size-4"
					>
						<X aria-hidden="true" />
					</button>
				</div>
			) : null}
			<PromptInput
				onSubmit={handleSubmit}
				className="mx-auto flex w-full max-w-3xl items-end gap-2 rounded-[26px] border border-border bg-background p-2 shadow-sm focus-within:ring-2 focus-within:ring-foreground/20"
			>
				<PromptInputActionAddAttachments />
				<PromptInputTextarea
					value={text}
					onChange={(e) => setText(e.target.value)}
					onKeyDown={handleKeyDown}
					placeholder="Message HIMAL AI"
					aria-label="Message HIMAL AI"
				/>
				{isStreaming ? (
					<PromptInputSubmit status="streaming" onStop={stopStreaming} />
				) : (
					<PromptInputSubmit disabled={!text.trim()} />
				)}
			</PromptInput>
			{hasQueuedUserMessage ? (
				<p
					role="status"
					className="mx-auto mt-2 w-full max-w-3xl text-center text-xs text-muted-foreground"
				>
					Queued — will send when online
				</p>
			) : null}
		</div>
	);
}
