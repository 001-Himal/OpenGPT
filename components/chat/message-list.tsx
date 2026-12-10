"use client";

import { useEffect, useMemo, useRef } from "react";

import {
	Conversation,
	ConversationContent,
} from "@/components/ai-elements/conversation";
import { MessageItem } from "./message-item";
import { useChatStore } from "@/stores/chat-store";
import type { Message } from "@/types/index";

export interface MessageListProps {
	conversationId: string;
}

const NEAR_BOTTOM_PX = 120;

/**
 * Thread column (Task 8 brief): store messages sorted by createdAt
 * (defensive copy), a trailing streaming assistant bubble while the
 * store streams for this conversation, near-bottom auto-scroll, and a
 * centered "How can I help?" empty state.
 */
export function MessageList({ conversationId }: MessageListProps) {
	const messages = useChatStore((s) => s.messagesById[conversationId]);
	const streaming = useChatStore((s) => s.streaming);
	const containerRef = useRef<HTMLDivElement | null>(null);
	const firstLoadRef = useRef(true);

	const sorted = useMemo(
		() =>
			[...(messages ?? [])]
				.filter((m) => m.deletedAt == null)
				.sort((a, b) => a.createdAt - b.createdAt),
		[messages],
	);

	const isStreamingHere = streaming?.conversationId === conversationId;
	const streamingText = isStreamingHere ? streaming.text : "";

	const streamingMessage: Message | null = useMemo(() => {
		if (!isStreamingHere) return null;
		const now = Date.now();
		return {
			id: `streaming-${streaming.userMessageId}`,
			userId: "",
			conversationId,
			role: "assistant",
			blocks: [{ type: "text", text: streamingText }],
			modelUsed: null,
			usage: null,
			editedFromId: null,
			attachments: null,
			version: 0,
			createdAt: now,
			updatedAt: now,
			deletedAt: null,
		};
	}, [isStreamingHere, streaming, streamingText, conversationId]);

	// New conversation: treat the next scroll as a first load.
	useEffect(() => {
		firstLoadRef.current = true;
	}, [conversationId]);

	// Auto-scroll when within 120px of the bottom (or on first load).
	useEffect(() => {
		const el = containerRef.current;
		if (!el) return;
		const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
		if (firstLoadRef.current || distance <= NEAR_BOTTOM_PX) {
			el.scrollTop = el.scrollHeight;
		}
		firstLoadRef.current = false;
	}, [conversationId, sorted, streamingText, isStreamingHere]);

	if (sorted.length === 0 && !isStreamingHere) {
		return (
			<div className="flex min-h-0 flex-1 items-center justify-center px-4">
				<h1 className="text-center text-2xl font-semibold text-foreground">
					How can I help?
				</h1>
			</div>
		);
	}

	return (
		<Conversation ref={containerRef} className="min-h-0 flex-1">
			<ConversationContent>
				{sorted.map((message) => (
					<MessageItem key={message.id} message={message} />
				))}
				{streamingMessage ? (
					<MessageItem message={streamingMessage} isStreamingLast />
				) : null}
			</ConversationContent>
		</Conversation>
	);
}
