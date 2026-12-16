"use client";

import { useEffect, useRef, useState } from "react";
import { Brain, Loader2, Send, Sparkles, Trash2, X } from "lucide-react";

import { getDesktopApi } from "@/lib/desktop";
import { fetchModels } from "@/lib/models-client";
import type { ModelProfile } from "@/lib/providers/types";
import { cn } from "@/lib/utils";
import { useSettingsStore } from "@/stores/settings-store";

interface BrainChatMessage {
	id: string;
	role: "user" | "assistant";
	content: string;
	actionsApplied?: string[];
}

export interface BrainChatModalProps {
	open: boolean;
	onClose: () => void;
	entryCount: number;
	onBrainChanged: () => Promise<void> | void;
}

const STARTER_PROMPTS = [
	"Audit my Second Brain and remove any unwanted, junk, or duplicate entries",
	"Summarize what you know about me and my active projects",
	"Find outdated or conflicting decisions and clean them up",
];

export function BrainChatModal({
	open,
	onClose,
	entryCount,
	onBrainChanged,
}: BrainChatModalProps) {
	const settings = useSettingsStore((s) => s.settings);
	const [models, setModels] = useState<ModelProfile[]>([]);
	const [selectedKey, setSelectedKey] = useState("");
	const [messages, setMessages] = useState<BrainChatMessage[]>([]);
	const [input, setInput] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const listEndRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (!open) return;
		let cancelled = false;
		const blacklist = settings?.blacklistedModels ?? [];
		fetchModels()
			.then((res) => {
				if (cancelled) return;
				const enabled = res.models.filter((m) => {
					if (!m.enabled) return false;
					const full = `${m.providerId}:${m.id}`;
					return !blacklist.includes(full) && !blacklist.includes(m.id);
				});
				setModels(enabled);
				setSelectedKey((prev) => {
					if (prev && enabled.some((m) => `${m.providerId}:${m.id}` === prev)) {
						return prev;
					}
					const defMatch = enabled.find(
						(m) =>
							m.providerId === settings?.defaultProviderId &&
							m.id === settings?.defaultModelId,
					);
					const firstFree = enabled.find((m) => m.isFree) ?? enabled[0];
					const chosen = defMatch ?? firstFree;
					return chosen ? `${chosen.providerId}:${chosen.id}` : "";
				});
			})
			.catch(() => undefined);
		return () => {
			cancelled = true;
		};
	}, [open, settings?.blacklistedModels, settings?.defaultProviderId, settings?.defaultModelId]);

	useEffect(() => {
		listEndRef.current?.scrollIntoView({ behavior: "smooth" });
	}, [messages, busy]);

	if (!open) return null;

	const selectedModel = models.find(
		(m) => `${m.providerId}:${m.id}` === selectedKey,
	);

	const sendPrompt = async (textOverride?: string) => {
		const trimmed = (textOverride ?? input).trim();
		if (!trimmed || busy || !selectedModel) return;

		setError(null);
		if (!textOverride) setInput("");

		const userMsg: BrainChatMessage = {
			id: `u-${Date.now()}`,
			role: "user",
			content: trimmed,
		};
		const nextHistory = [...messages, userMsg];
		setMessages(nextHistory);
		setBusy(true);

		try {
			const res = await getDesktopApi().brainChat({
				providerId: selectedModel.providerId,
				modelId: selectedModel.id,
				messages: nextHistory.map((m) => ({
					role: m.role,
					content: m.content,
				})),
			});
			setMessages((prev) => [
				...prev,
				{
					id: `a-${Date.now()}`,
					role: "assistant",
					content: res.reply,
					actionsApplied: res.actionsApplied,
				},
			]);
			if (res.changed) {
				await onBrainChanged();
			}
		} catch (err) {
			setError(
				err instanceof Error
					? err.message
					: "Second Brain manager request failed.",
			);
		} finally {
			setBusy(false);
		}
	};

	return (
		<div
			role="dialog"
			aria-modal="true"
			aria-label="Second Brain AI Manager"
			className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-[2px] sm:p-6"
			onClick={onClose}
		>
			<div
				className="flex h-[82vh] max-h-[700px] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--popover-border)] bg-[var(--surface-popover)] shadow-2xl"
				onClick={(e) => e.stopPropagation()}
			>
				{/* Header */}
				<div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
					<div className="flex items-center gap-2.5">
						<div className="flex size-8 items-center justify-center rounded-xl bg-blue-500/15 text-blue-400">
							<Brain className="size-4" />
						</div>
						<div>
							<h2 className="text-sm font-semibold text-foreground">
								Second Brain Manager
							</h2>
							<p className="text-[11px] text-muted-foreground">
								Curate, audit, or remove unwanted memories ({entryCount} items)
							</p>
						</div>
					</div>

					<div className="flex items-center gap-1.5">
						<select
							value={selectedKey}
							onChange={(e) => setSelectedKey(e.target.value)}
							aria-label="Second Brain manager model"
							className="max-w-[200px] truncate rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground"
						>
							{models.length === 0 ? (
								<option value="">No enabled models</option>
							) : (
								models.map((m) => (
									<option
										key={`${m.providerId}:${m.id}`}
										value={`${m.providerId}:${m.id}`}
									>
										{m.displayName} ({m.providerId})
									</option>
								))
							)}
						</select>
						{messages.length > 0 ? (
							<button
								type="button"
								onClick={() => setMessages([])}
								title="Clear chat"
								aria-label="Clear chat"
								className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-[var(--sidebar-hover)] hover:text-foreground"
							>
								<Trash2 className="size-3.5" />
							</button>
						) : null}
						<button
							type="button"
							onClick={onClose}
							aria-label="Close Brain manager"
							className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-[var(--sidebar-hover)] hover:text-foreground"
						>
							<X className="size-4" />
						</button>
					</div>
				</div>

				{/* Messages */}
				<div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
					{messages.length === 0 ? (
						<div className="flex h-full flex-col items-center justify-center gap-4 text-center">
							<div className="flex size-12 items-center justify-center rounded-2xl bg-blue-500/10 text-blue-400">
								<Sparkles className="size-5" />
							</div>
							<div className="max-w-md space-y-1">
								<p className="text-sm font-medium text-foreground">
									Manage your Second Brain with AI
								</p>
								<p className="text-xs text-muted-foreground">
									Pick a model above and ask it to inspect, merge, organize, or delete unwanted entries.
								</p>
							</div>
							<div className="flex max-w-lg flex-wrap justify-center gap-2">
								{STARTER_PROMPTS.map((p) => (
									<button
										key={p}
										type="button"
										disabled={!selectedModel || busy}
										onClick={() => void sendPrompt(p)}
										className="rounded-xl border border-border bg-background/60 px-3 py-2 text-left text-xs text-foreground transition-colors hover:bg-[var(--sidebar-hover)] disabled:opacity-40"
									>
										{p}
									</button>
								))}
							</div>
						</div>
					) : (
						messages.map((msg) => (
							<div
								key={msg.id}
								className={cn(
									"flex flex-col gap-1",
									msg.role === "user" ? "items-end" : "items-start",
								)}
							>
								<div
									className={cn(
										"max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed",
										msg.role === "user"
											? "bg-foreground text-background"
											: "border border-border bg-background/70 text-foreground",
									)}
								>
									{msg.content}
								</div>
								{msg.actionsApplied && msg.actionsApplied.length > 0 ? (
									<div className="flex flex-wrap gap-1">
										{msg.actionsApplied.map((act, idx) => (
											<span
												key={idx}
												className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-400"
											>
												{act}
											</span>
										))}
									</div>
								) : null}
							</div>
						))
					)}
					{busy ? (
						<div className="flex items-center gap-2 text-xs text-muted-foreground">
							<Loader2 className="size-3.5 animate-spin" />
							<span>Reviewing Second Brain…</span>
						</div>
					) : null}
					<div ref={listEndRef} />
				</div>

				{error ? (
					<div className="mx-4 mb-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
						{error}
					</div>
				) : null}

				{/* Input */}
				<form
					onSubmit={(e) => {
						e.preventDefault();
						void sendPrompt();
					}}
					className="flex items-center gap-2 border-t border-border p-3"
				>
					<input
						type="text"
						value={input}
						onChange={(e) => setInput(e.target.value)}
						placeholder={
							selectedModel
								? "Ask to clean up, remove, merge, or inspect Brain entries…"
								: "Configure a model first to chat…"
						}
						disabled={!selectedModel || busy}
						className="min-w-0 flex-1 rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-foreground/20 disabled:opacity-50"
					/>
					<button
						type="submit"
						disabled={!input.trim() || !selectedModel || busy}
						aria-label="Send Brain command"
						className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-foreground text-background transition-opacity hover:opacity-90 disabled:opacity-40"
					>
						<Send className="size-3.5" />
					</button>
				</form>
			</div>
		</div>
	);
}
