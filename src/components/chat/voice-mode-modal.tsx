"use client";

import { useState } from "react";
import { Mic, MicOff, Volume2, X } from "lucide-react";

import { VoiceWaveIcon } from "@/components/icons/chatgpt-icons";
import { useDictation, useTts } from "@/hooks/use-speech";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/stores/chat-store";
import { useUiStore } from "@/stores/ui-store";

export interface VoiceModeModalProps {
	activeConversationId?: string;
}

/**
 * ChatGPT Voice Mode full-screen overlay: animated pulsing orb, live
 * speech-to-text capture, sends to the active conversation (or creates
 * one), and speaks replies aloud using Web Speech synthesis.
 */
export function VoiceModeModal({ activeConversationId }: VoiceModeModalProps) {
	const open = useUiStore((s) => s.voiceOpen);
	const setOpen = useUiStore((s) => s.setVoiceOpen);
	const setActiveConversationId = useUiStore((s) => s.setActiveConversationId);
	const sendMessage = useChatStore((s) => s.sendMessage);
	const createConversation = useChatStore((s) => s.createConversation);
	const streaming = useChatStore((s) => s.streaming);

	const [transcript, setTranscript] = useState("");
	const { speak, stop: stopTts, speakingMessageId } = useTts();

	const { supported, listening, transcribing, toggle, stop } = useDictation((chunk) => {
		setTranscript((prev) => (prev ? `${prev} ${chunk}` : chunk));
	});

	if (!open) return null;

	const handleSendVoice = async () => {
		const trimmed = transcript.trim();
		if (!trimmed) return;
		stop();
		setTranscript("");
		let targetId = activeConversationId;
		if (!targetId) {
			const conv = await createConversation({
				title: trimmed.slice(0, 42),
			});
			targetId = conv.id;
			setActiveConversationId(conv.id);
		}
		await sendMessage(targetId, trimmed);
		const msgs = useChatStore.getState().messagesById[targetId] ?? [];
		const lastAssistant = [...msgs]
			.reverse()
			.find((m) => m.role === "assistant");
		if (lastAssistant) {
			const text = lastAssistant.blocks
				.map((b) => ("text" in b ? String(b.text) : ""))
				.join(" ");
			if (text.trim()) speak(lastAssistant.id, text);
		}
	};

	const handleClose = () => {
		stop();
		stopTts();
		setOpen(false);
	};

	return (
		<div
			role="dialog"
			aria-modal="true"
			aria-label="Voice mode"
			className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-black/95 px-6 py-10 text-white"
		>
			<div className="flex w-full max-w-2xl items-center justify-between">
				<span className="text-sm font-medium text-white/70">
					Voice Mode
				</span>
				<button
					type="button"
					onClick={handleClose}
					aria-label="Close voice mode"
					className="inline-flex size-10 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
				>
					<X className="size-5" />
				</button>
			</div>

			<div className="flex flex-col items-center gap-8 text-center">
				<div
					className={cn(
						"flex size-44 items-center justify-center rounded-full bg-gradient-to-br from-sky-400 via-blue-600 to-indigo-700 shadow-2xl transition-transform",
						(listening || streaming || speakingMessageId) &&
							"animate-voice-orb",
					)}
				>
					<VoiceWaveIcon className="size-16 text-white/95" />
				</div>

				<div className="max-w-md space-y-2">
					<p className="text-lg font-medium text-white">
						{listening
							? "Listening…"
							: transcribing
								? "Transcribing…"
								: streaming
									? "Thinking…"
									: speakingMessageId
										? "Speaking…"
										: supported
											? "Tap the mic and start speaking"
											: "Speech recognition isn't supported in this browser — type below"}
					</p>
					{transcript ? (
						<p className="rounded-2xl bg-white/10 px-4 py-2.5 text-sm text-white/90">
							{transcript}
						</p>
					) : null}
				</div>

				<div className="flex w-full max-w-md items-center gap-2">
					<input
						type="text"
						value={transcript}
						onChange={(e) => setTranscript(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === "Enter") void handleSendVoice();
						}}
						placeholder="Or type your voice prompt…"
						aria-label="Voice transcript"
						className="min-w-0 flex-1 rounded-full border border-white/15 bg-white/10 px-4 py-2.5 text-sm text-white placeholder:text-white/50 focus:outline-none focus:ring-2 focus:ring-blue-500"
					/>
					<button
						type="button"
						disabled={!transcript.trim() || Boolean(streaming)}
						onClick={() => void handleSendVoice()}
						className="rounded-full bg-white px-4 py-2.5 text-sm font-medium text-black transition-opacity hover:opacity-90 disabled:opacity-40"
					>
						Send
					</button>
				</div>
			</div>

			<div className="flex items-center gap-4">
				<button
					type="button"
					disabled={!supported}
					onClick={toggle}
					aria-label={listening ? "Mute microphone" : "Start listening"}
					className={cn(
						"inline-flex size-14 items-center justify-center rounded-full transition-colors disabled:opacity-40",
						listening
							? "bg-red-500 text-white hover:bg-red-600"
							: "bg-white/15 text-white hover:bg-white/25",
					)}
				>
					{listening ? <MicOff className="size-6" /> : <Mic className="size-6" />}
				</button>
				{speakingMessageId ? (
					<button
						type="button"
						onClick={stopTts}
						aria-label="Stop speaking"
						className="inline-flex size-14 items-center justify-center rounded-full bg-blue-600 text-white hover:bg-blue-500"
					>
						<Volume2 className="size-6" />
					</button>
				) : null}
				<button
					type="button"
					onClick={handleClose}
					aria-label="End voice session"
					className="inline-flex size-14 items-center justify-center rounded-full bg-white/10 text-white hover:bg-red-500/80"
				>
					<X className="size-6" />
				</button>
			</div>
		</div>
	);
}
