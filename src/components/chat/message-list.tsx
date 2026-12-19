"use client";

import { useEffect, useMemo, useRef, useState, type WheelEvent } from "react";
import { ArrowDown } from "lucide-react";

import {
	Conversation,
	ConversationContent,
} from "@/components/ai-elements/conversation";
import { useChatStore } from "@/stores/chat-store";
import type { Message } from "@/types/index";
import { MessageItem } from "./message-item";
import { ScrollTimeline, type TimelineItem } from "./scroll-timeline";

export interface MessageListProps {
	conversationId: string;
}

export function MessageList({ conversationId }: MessageListProps) {
	const messages = useChatStore((s) => s.messagesById[conversationId]);
	const streaming = useChatStore((s) => s.streaming);
	const containerRef = useRef<HTMLDivElement | null>(null);
	const firstLoadRef = useRef(true);
	const stickToBottomRef = useRef(true);
	const lastScrollTopRef = useRef(0);
	const [showScrollBottom, setShowScrollBottom] = useState(false);

	const sorted = useMemo(
		() =>
			[...(messages ?? [])]
				.filter((m) => m.deletedAt == null)
				.sort((a, b) => a.createdAt - b.createdAt),
		[messages],
	);

	// Group edited user message variants (rootId -> list of variants) so
	// users can navigate `< 1 / 2 >` cleanly when a prompt was edited.
	const [selectedVariantByRoot, setSelectedVariantByRoot] = useState<
		Record<string, number>
	>({});

	const visibleMessages = useMemo(() => {
		// 1) User-edit variants (`editedFromId`)
		const userChildrenByRoot = new Map<string, Message[]>();
		for (const msg of sorted) {
			if (msg.role === "user" && msg.editedFromId) {
				const list = userChildrenByRoot.get(msg.editedFromId) ?? [];
				list.push(msg);
				userChildrenByRoot.set(msg.editedFromId, list);
			}
		}

		const hiddenIds = new Set<string>();
		const branchMap = new Map<
			string,
			{ index: number; total: number; rootId: string }
		>();
		for (const [rootId, edits] of userChildrenByRoot.entries()) {
			const rootMsg = sorted.find((m) => m.id === rootId);
			if (!rootMsg) continue;
			const variants = [rootMsg, ...edits];
			const selectedIdx =
				selectedVariantByRoot[rootId] ?? variants.length - 1;
			const clamped = Math.max(0, Math.min(variants.length - 1, selectedIdx));
			variants.forEach((v, i) => {
				if (i !== clamped) hiddenIds.add(v.id);
			});
			branchMap.set(variants[clamped]!.id, {
				index: clamped,
				total: variants.length,
				rootId,
			});
		}

		const afterUserFilter = sorted.filter((m) => !hiddenIds.has(m.id));

		// 2) Regenerated assistant variants (consecutive assistant turns after the same user turn)
		const result: Array<{
			msg: Message;
			branch?: { index: number; total: number; rootId: string };
		}> = [];

		let idx = 0;
		while (idx < afterUserFilter.length) {
			const cur = afterUserFilter[idx]!;
			if (cur.role !== "assistant") {
				result.push({ msg: cur, branch: branchMap.get(cur.id) });
				idx++;
				continue;
			}
			const group: Message[] = [cur];
			while (
				idx + group.length < afterUserFilter.length &&
				afterUserFilter[idx + group.length]!.role === "assistant"
			) {
				group.push(afterUserFilter[idx + group.length]!);
			}
			if (group.length === 1) {
				result.push({ msg: cur, branch: branchMap.get(cur.id) });
			} else {
				const rootKey = `asst:${group[0]!.id}`;
				const selectedIdx =
					selectedVariantByRoot[rootKey] ?? group.length - 1;
				const clamped = Math.max(0, Math.min(group.length - 1, selectedIdx));
				result.push({
					msg: group[clamped]!,
					branch: { index: clamped, total: group.length, rootId: rootKey },
				});
			}
			idx += group.length;
		}

		return result;
	}, [sorted, selectedVariantByRoot]);

	const isStreamingHere = streaming?.conversationId === conversationId;
	const streamingText = isStreamingHere ? streaming.text : "";
	const streamingReasoning = isStreamingHere ? streaming.reasoning : "";
	const streamingStepsLen = isStreamingHere ? streaming.steps.length : 0;

	const streamingMeta = useMemo(() => {
		if (!isStreamingHere || !streaming) return undefined;
		return {
			reasoning: streaming.reasoning,
			steps: streaming.steps,
			startedAt: streaming.startedAt,
			thinkingStartedAt: streaming.thinkingStartedAt,
			thinkingEndedAt: streaming.thinkingEndedAt,
		};
	}, [isStreamingHere, streaming]);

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

	useEffect(() => {
		firstLoadRef.current = true;
		stickToBottomRef.current = true;
		lastScrollTopRef.current = 0;
	}, [conversationId]);

	useEffect(() => {
		const el = containerRef.current;
		if (!el) return;
		if (firstLoadRef.current || stickToBottomRef.current) {
			el.scrollTop = el.scrollHeight;
			lastScrollTopRef.current = el.scrollTop;
		}
		firstLoadRef.current = false;
	}, [
		conversationId,
		sorted,
		streamingText,
		streamingReasoning,
		streamingStepsLen,
		isStreamingHere,
	]);

	const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
		if (e.deltaY < 0) {
			stickToBottomRef.current = false;
		}
	};

	const handleScroll = () => {
		const el = containerRef.current;
		if (!el) return;
		const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
		if (el.scrollTop < lastScrollTopRef.current - 2) {
			stickToBottomRef.current = false;
		} else if (distance <= 28) {
			stickToBottomRef.current = true;
		}
		lastScrollTopRef.current = el.scrollTop;
		setShowScrollBottom(distance > 160);
	};

	const scrollToBottom = () => {
		const el = containerRef.current;
		if (!el) return;
		stickToBottomRef.current = true;
		el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
	};

	const timelineItems: TimelineItem[] = useMemo(
		() =>
			visibleMessages.map(({ msg }) => {
				const rawText = (msg.blocks ?? [])
					.map((b) =>
						b.type === "text"
							? b.text
							: b.type === "markdown"
								? b.markdown
								: "",
					)
					.join(" ")
					.replace(/\s+/g, " ")
					.trim();
				return {
					id: msg.id,
					role: msg.role,
					preview: rawText.slice(0, 80) || msg.role,
				};
			}),
		[visibleMessages],
	);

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
		<div className="relative flex min-h-0 flex-1 flex-col">
			<Conversation
				ref={containerRef}
				onWheel={handleWheel}
				onScroll={handleScroll}
				className="min-h-0 flex-1"
			>
				<ConversationContent className="pb-10">
					{visibleMessages.map(({ msg, branch }) => (
						<div key={msg.id} id={`msg-${msg.id}`} className="scroll-mt-4">
							<MessageItem
								message={msg}
								branchInfo={
									branch
										? {
												index: branch.index,
												total: branch.total,
												onPrev: () =>
													setSelectedVariantByRoot((prev) => ({
														...prev,
														[branch.rootId]: Math.max(0, branch.index - 1),
													})),
												onNext: () =>
													setSelectedVariantByRoot((prev) => ({
														...prev,
														[branch.rootId]: Math.min(
															branch.total - 1,
															branch.index + 1,
														),
													})),
											}
										: undefined
								}
							/>
						</div>
					))}
					{streamingMessage ? (
						<MessageItem
							message={streamingMessage}
							isStreamingLast
							streamingMeta={streamingMeta}
						/>
					) : null}
				</ConversationContent>
			</Conversation>

			<ScrollTimeline containerRef={containerRef} items={timelineItems} />

			{showScrollBottom ? (
				<button
					type="button"
					onClick={scrollToBottom}
					aria-label="Scroll to bottom"
					className="absolute bottom-3 left-1/2 z-10 inline-flex size-8 -translate-x-1/2 items-center justify-center rounded-full border border-border bg-background/90 text-foreground shadow-md backdrop-blur hover:bg-muted"
				>
					<ArrowDown className="size-4" />
				</button>
			) : null}
		</div>
	);
}
