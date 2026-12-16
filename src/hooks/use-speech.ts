"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useUiStore } from "@/stores/ui-store";

interface SpeechRecognitionAlternativeLike {
	transcript: string;
}

interface SpeechRecognitionResultLike {
	isFinal: boolean;
	0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
	resultIndex: number;
	results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
	continuous: boolean;
	interimResults: boolean;
	lang: string;
	onresult: ((event: SpeechRecognitionEventLike) => void) | null;
	onerror: (() => void) | null;
	onend: (() => void) | null;
	start: () => void;
	stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
	if (typeof window === "undefined") return null;
	const win = window as unknown as {
		SpeechRecognition?: SpeechRecognitionCtor;
		webkitSpeechRecognition?: SpeechRecognitionCtor;
	};
	return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function hasDesktopSpeech(): boolean {
	return (
		typeof window !== "undefined" &&
		Boolean(window.himal?.transcribeSpeech) &&
		typeof navigator !== "undefined" &&
		Boolean(navigator.mediaDevices?.getUserMedia)
	);
}

function hasDesktopTts(): boolean {
	return typeof window !== "undefined" && Boolean(window.himal?.synthesizeSpeech);
}

function float32ToBase64(samples: Float32Array): string {
	const bytes = new Uint8Array(
		samples.buffer,
		samples.byteOffset,
		samples.byteLength,
	);
	const chunkSize = 0x8000;
	let binary = "";
	for (let i = 0; i < bytes.length; i += chunkSize) {
		const slice = bytes.subarray(i, i + chunkSize);
		binary += String.fromCharCode(...slice);
	}
	return btoa(binary);
}

function base64ToBlobUrl(wavBase64: string): string {
	const binary = atob(wavBase64);
	const len = binary.length;
	const bytes = new Uint8Array(len);
	for (let i = 0; i < len; i++) {
		bytes[i] = binary.charCodeAt(i);
	}
	const blob = new Blob([bytes], { type: "audio/wav" });
	return URL.createObjectURL(blob);
}

function resampleTo16k(
	chunks: Float32Array[],
	sourceSampleRate: number,
): Float32Array {
	let totalLen = 0;
	for (const c of chunks) totalLen += c.length;
	if (totalLen === 0) return new Float32Array(0);

	const merged = new Float32Array(totalLen);
	let offset = 0;
	for (const c of chunks) {
		merged.set(c, offset);
		offset += c.length;
	}

	if (sourceSampleRate === 16000) return merged;

	const ratio = sourceSampleRate / 16000;
	const targetLen = Math.max(1, Math.round(merged.length / ratio));
	const out = new Float32Array(targetLen);
	for (let i = 0; i < targetLen; i++) {
		const srcPos = i * ratio;
		const i0 = Math.floor(srcPos);
		const i1 = Math.min(merged.length - 1, i0 + 1);
		const frac = srcPos - i0;
		out[i] = merged[i0]! * (1 - frac) + merged[i1]! * frac;
	}
	return out;
}

function cleanTextForSpeech(text: string): string {
	return text
		.replace(/```[\s\S]*?```/g, " code block. ")
		.replace(/`([^`]+)`/g, "$1")
		.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
		.replace(/^#{1,6}\s+/gm, "")
		.replace(/[*_~>-]{1,3}/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

function splitSpeechChunks(text: string, maxLen = 280): string[] {
	if (text.length <= maxLen) return [text];
	const sentences = text.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g) ?? [text];
	const chunks: string[] = [];
	let current = "";
	for (const s of sentences) {
		const piece = s.trim();
		if (!piece) continue;
		if (!current) {
			current = piece;
		} else if (current.length + 1 + piece.length <= maxLen) {
			current += " " + piece;
		} else {
			chunks.push(current);
			current = piece;
		}
	}
	if (current) chunks.push(current);
	return chunks.length > 0 ? chunks : [text];
}

// Singleton playback controller so all components share one active TTS stream
let activeTtsRunId = 0;
let activeAudioEl: HTMLAudioElement | null = null;
let activeAudioUrl: string | null = null;

function stopGlobalTtsPlayback(): void {
	activeTtsRunId++;
	if (activeAudioEl) {
		try {
			activeAudioEl.pause();
			activeAudioEl.src = "";
		} catch {
			// ignore
		}
		activeAudioEl = null;
	}
	if (activeAudioUrl) {
		URL.revokeObjectURL(activeAudioUrl);
		activeAudioUrl = null;
	}
	if (typeof window !== "undefined" && "speechSynthesis" in window) {
		try {
			window.speechSynthesis.cancel();
		} catch {
			// ignore
		}
	}
}

export function useTts() {
	const speakingMessageId = useUiStore((s) => s.speakingMessageId);
	const setSpeakingMessageId = useUiStore((s) => s.setSpeakingMessageId);
	const speechVoiceName = useUiStore((s) => s.speechVoiceName);
	const speechSpeed = useUiStore((s) => s.speechSpeed);

	const supported =
		hasDesktopTts() ||
		(typeof window !== "undefined" && "speechSynthesis" in window);

	const stop = useCallback(() => {
		stopGlobalTtsPlayback();
		setSpeakingMessageId(null);
	}, [setSpeakingMessageId]);

	const speakFallbackWebSpeech = useCallback(
		(messageId: string, clean: string) => {
			if (typeof window === "undefined" || !("speechSynthesis" in window)) {
				setSpeakingMessageId(null);
				return;
			}
			const utterance = new SpeechSynthesisUtterance(clean);
			if (speechVoiceName) {
				const voices = window.speechSynthesis.getVoices();
				const match = voices.find((v) => v.name === speechVoiceName);
				if (match) utterance.voice = match;
			}
			utterance.rate = speechSpeed;
			utterance.onend = () => setSpeakingMessageId(null);
			utterance.onerror = () => setSpeakingMessageId(null);
			setSpeakingMessageId(messageId);
			window.speechSynthesis.speak(utterance);
		},
		[speechVoiceName, speechSpeed, setSpeakingMessageId],
	);

	const speak = useCallback(
		(messageId: string, text: string) => {
			if (!supported) return;
			if (speakingMessageId === messageId) {
				stop();
				return;
			}
			stop();
			const clean = cleanTextForSpeech(text);
			if (!clean) return;

			if (!hasDesktopTts()) {
				speakFallbackWebSpeech(messageId, clean);
				return;
			}

			const runId = ++activeTtsRunId;
			setSpeakingMessageId(messageId);
			const voice = speechVoiceName || "af_heart";
			const chunks = splitSpeechChunks(clean);

			void (async () => {
				try {
					let nextPromise: Promise<{ wavBase64: string }> | null =
						window.himal!.synthesizeSpeech({
							text: chunks[0]!,
							voice,
							speed: speechSpeed,
						});

					for (let i = 0; i < chunks.length; i++) {
						if (activeTtsRunId !== runId || !nextPromise) return;
						const res = await nextPromise;
						if (activeTtsRunId !== runId) return;

						// Prefetch next chunk while current chunk plays
						if (i + 1 < chunks.length) {
							nextPromise = window.himal!.synthesizeSpeech({
								text: chunks[i + 1]!,
								voice,
								speed: speechSpeed,
							});
						} else {
							nextPromise = null;
						}

						if (!res.wavBase64) continue;
						const url = base64ToBlobUrl(res.wavBase64);
						activeAudioUrl = url;
						const audio = new Audio(url);
						activeAudioEl = audio;

						await new Promise<void>((resolve) => {
							audio.onended = () => resolve();
							audio.onerror = () => resolve();
							audio.play().catch(() => resolve());
						});

						if (activeAudioUrl === url) {
							URL.revokeObjectURL(url);
							activeAudioUrl = null;
						}
						if (activeAudioEl === audio) {
							activeAudioEl = null;
						}
					}

					if (activeTtsRunId === runId) {
						setSpeakingMessageId(null);
					}
				} catch {
					if (activeTtsRunId === runId) {
						// Fallback to browser TTS if local model unavailable
						speakFallbackWebSpeech(messageId, clean);
					}
				}
			})();
		},
		[
			supported,
			speakingMessageId,
			speechVoiceName,
			speechSpeed,
			stop,
			setSpeakingMessageId,
			speakFallbackWebSpeech,
		],
	);

	return { supported, speakingMessageId, speak, stop };
}

export function useDictation(onTranscript: (text: string) => void) {
	const [listening, setListening] = useState(false);
	const [transcribing, setTranscribing] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [supported, setSupported] = useState(false);

	const recRef = useRef<SpeechRecognitionLike | null>(null);
	const streamRef = useRef<MediaStream | null>(null);
	const audioCtxRef = useRef<AudioContext | null>(null);
	const processorRef = useRef<ScriptProcessorNode | null>(null);
	const chunksRef = useRef<Float32Array[]>([]);
	const sampleRateRef = useRef<number>(48000);
	const onTranscriptRef = useRef(onTranscript);
	onTranscriptRef.current = onTranscript;

	const cleanupAudioCapture = useCallback(() => {
		try {
			processorRef.current?.disconnect();
		} catch {
			// ignore
		}
		processorRef.current = null;
		if (audioCtxRef.current) {
			void audioCtxRef.current.close().catch(() => undefined);
			audioCtxRef.current = null;
		}
		if (streamRef.current) {
			for (const track of streamRef.current.getTracks()) {
				track.stop();
			}
			streamRef.current = null;
		}
	}, []);

	useEffect(() => {
		setSupported(hasDesktopSpeech() || getSpeechRecognitionCtor() !== null);
		return () => {
			cleanupAudioCapture();
			try {
				recRef.current?.stop();
			} catch {
				// ignore
			}
		};
	}, [cleanupAudioCapture]);

	const stopAndTranscribeDesktop = useCallback(async () => {
		const recordedChunks = chunksRef.current;
		const sr = sampleRateRef.current;
		chunksRef.current = [];
		cleanupAudioCapture();
		setListening(false);

		const pcm16k = resampleTo16k(recordedChunks, sr);
		// Skip ultra-short clicks (< 0.15s)
		if (pcm16k.length < 2400) return;

		setTranscribing(true);
		setError(null);
		try {
			const pcmFloat32Base64 = float32ToBase64(pcm16k);
			const res = await window.himal!.transcribeSpeech({ pcmFloat32Base64 });
			const text = res.text?.trim();
			if (text) {
				onTranscriptRef.current(text);
			}
		} catch (err) {
			setError(
				err instanceof Error
					? err.message
					: "Local Whisper transcription failed.",
			);
		} finally {
			setTranscribing(false);
		}
	}, [cleanupAudioCapture]);

	const stop = useCallback(() => {
		if (streamRef.current || audioCtxRef.current) {
			void stopAndTranscribeDesktop();
			return;
		}
		try {
			recRef.current?.stop();
		} catch {
			// ignore
		}
		recRef.current = null;
		setListening(false);
	}, [stopAndTranscribeDesktop]);

	const toggle = useCallback(() => {
		if (transcribing) return;
		if (listening) {
			stop();
			return;
		}
		setError(null);

		if (hasDesktopSpeech()) {
			void (async () => {
				try {
					const stream = await navigator.mediaDevices.getUserMedia({
						audio: {
							channelCount: 1,
							echoCancellation: true,
							noiseSuppression: true,
							autoGainControl: true,
						},
					});
					const audioCtx = new AudioContext();
					const source = audioCtx.createMediaStreamSource(stream);
					const processor = audioCtx.createScriptProcessor(4096, 1, 1);

					chunksRef.current = [];
					sampleRateRef.current = audioCtx.sampleRate;
					streamRef.current = stream;
					audioCtxRef.current = audioCtx;
					processorRef.current = processor;

					processor.onaudioprocess = (ev) => {
						const input = ev.inputBuffer.getChannelData(0);
						chunksRef.current.push(new Float32Array(input));
					};

					// Connect through a muted gain node so ScriptProcessor runs without speaker feedback
					const silentGain = audioCtx.createGain();
					silentGain.gain.value = 0;
					source.connect(processor);
					processor.connect(silentGain);
					silentGain.connect(audioCtx.destination);

					setListening(true);
				} catch (err) {
					cleanupAudioCapture();
					setListening(false);
					setError(
						err instanceof Error
							? err.message
							: "Microphone access was denied.",
					);
				}
			})();
			return;
		}

		const Ctor = getSpeechRecognitionCtor();
		if (!Ctor) return;
		const rec = new Ctor();
		rec.continuous = true;
		rec.interimResults = false;
		rec.lang = "en-US";
		rec.onresult = (event) => {
			let appended = "";
			for (let i = event.resultIndex; i < event.results.length; i++) {
				const result = event.results[i];
				if (result?.isFinal && result[0]?.transcript) {
					appended += result[0].transcript + " ";
				}
			}
			if (appended.trim()) onTranscriptRef.current(appended.trim());
		};
		rec.onerror = () => setListening(false);
		rec.onend = () => {
			setListening(false);
			recRef.current = null;
		};
		recRef.current = rec;
		try {
			rec.start();
			setListening(true);
		} catch {
			setListening(false);
		}
	}, [listening, transcribing, stop, cleanupAudioCapture]);

	return {
		supported,
		listening,
		transcribing,
		error,
		clearError: () => setError(null),
		toggle,
		stop,
	};
}
