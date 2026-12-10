"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Pencil, RotateCcw } from "lucide-react";

import {
	Message,
	MessageAction,
	MessageActions,
	MessageContent,
} from "@/components/ai-elements/message";
import {
	BlockRenderer,
	blocksToPlainText,
} from "@/components/message-renderer/block-renderer";
import { parseBlocksForMessage } from "@/lib/blocks";
import { Button } from "@/components/ui/button";
import { useChatStore } from "@/stores/chat-store";
import type { Message as MessageType } from "@/types/index";
import { cn } from "@/lib/utils";

export interface MessageItemProps {
	message: MessageType;
	/** True for the synthetic trailing streaming bubble (no actions). */
	isStreamingLast?: boolean;
}

/**
 * One thread row (Task 8 brief): user → right-aligned muted bubble with
 * Copy/Edit below-right (hover/focus reveal, always shown on touch);
 * assistant → plain full-width column with Copy/Regenerate actions.
 * Edit swaps the bubble for an autofocused textarea; Save delegates to
 * the store's lineage-aware `editUserMessage`.
 */
export function MessageItem({ message, isStreamingLast }: MessageItemProps) {
	const editUserMessage = useChatStore((s) => s.editUserMessage);
	const regenerate = useChatStore((s) => s.regenerate);
	const queuedIds = useChatStore((s) => s.queuedIds);
	// Single render choke point: persisted blocks are validated here
	// (parseBlocks semantics) before BlockRenderer/copy/edit ever see
	// them, so a malformed stored payload can never crash the thread.
	const safeBlocks = parseBlocksForMessage(message.blocks);
	const [copied, setCopied] = useState(false);
	const [editing, setEditing] = useState(false);
	const [draft, setDraft] = useState("");
	const copiedTimer = useRef<number | undefined>(undefined);

	const isUser = message.role === "user";
	const isQueued = isUser && queuedIds.includes(message.id);

	useEffect(() => {
		return () => {
			if (copiedTimer.current !== undefined) {
				window.clearTimeout(copiedTimer.current);
			}
		};
	}, []);

	const handleCopy = async () => {
		try {
			await navigator.clipboard.writeText(
				blocksToPlainText(safeBlocks),
			);
		} catch {
			return;
		}
		setCopied(true);
		if (copiedTimer.current !== undefined) {
			window.clearTimeout(copiedTimer.current);
		}
		copiedTimer.current = window.setTimeout(() => setCopied(false), 1500);
	};

	const startEdit = () => {
		setDraft(blocksToPlainText(safeBlocks));
		setEditing(true);
	};

	const handleSave = () => {
		if (!draft.trim()) return;
		setEditing(false);
		void editUserMessage(message.id, draft);
	};

	const copyButton = (
		<MessageAction
			onClick={handleCopy}
			aria-label="Copy message"
			title="Copy"
		>
			{copied ? (
				<Check aria-hidden="true" />
			) : (
				<Copy aria-hidden="true" />
			)}
		</MessageAction>
	);

	if (isUser) {
		return (
			<Message
				from="user"
				data-testid="message-item"
				data-role="user"
				className="flex-col items-end"
			>
				{editing ? (
					<div className="ml-auto w-full max-w-[75%] min-w-0 sm:max-w-[70%]">
						<textarea
							autoFocus
							value={draft}
							onChange={(e) => setDraft(e.target.value)}
							rows={3}
							aria-label="Edit message"
							className="w-full resize-y rounded-3xl border border-border bg-background px-4 py-3 text-[15px] leading-6 text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30"
						/>
						<div className="mt-2 flex items-center justify-end gap-2">
							<Button
								type="button"
								variant="ghost"
								size="sm"
								onClick={() => setEditing(false)}
							>
								Cancel
							</Button>
							<Button
								type="button"
								size="sm"
								disabled={!draft.trim()}
								onClick={handleSave}
							>
								Save
							</Button>
						</div>
					</div>
				) : (
					<>
						<MessageContent className="ml-auto max-w-[75%] rounded-3xl bg-muted px-4 py-2.5 text-foreground sm:max-w-[70%] sm:px-5">
							<BlockRenderer blocks={safeBlocks} />
						</MessageContent>
						{isQueued ? (
							<span
								data-testid="queued-chip"
								aria-label="Queued"
								className="mt-1 inline-flex items-center rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground"
							>
								Queued
							</span>
						) : null}
						<MessageActions
							className={cn(
								"mt-1 justify-end transition-opacity",
								"opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
								"[@media(hover:none)]:opacity-100",
							)}
						>
							{copyButton}
							<MessageAction
								onClick={startEdit}
								aria-label="Edit message"
								title="Edit"
							>
								<Pencil aria-hidden="true" />
							</MessageAction>
						</MessageActions>
					</>
				)}
			</Message>
		);
	}

	return (
		<Message
			from="assistant"
			data-testid="message-item"
			data-role="assistant"
			className="flex-col items-start"
		>
			<MessageContent className="w-full max-w-3xl">
				<BlockRenderer blocks={safeBlocks} />
			</MessageContent>
			{isStreamingLast ? null : (
				<MessageActions className="mt-1">
					{copyButton}
					<MessageAction
						onClick={() => void regenerate(message.id)}
						aria-label="Regenerate response"
						title="Regenerate"
					>
						<RotateCcw aria-hidden="true" />
					</MessageAction>
				</MessageActions>
			)}
		</Message>
	);
}
