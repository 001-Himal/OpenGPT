"use client";

import { useEffect, useRef, useState } from "react";
import {
	Check,
	ChevronDown,
	Loader2,
	RefreshCw,
	Send,
	Trash2,
	X,
} from "lucide-react";

import { Response } from "@/components/ai-elements/response";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
import { getDesktopApi } from "@/lib/desktop";
import { fetchModels, type ProviderInfo } from "@/lib/models-client";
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

const BRAIN_MODEL_STORAGE_KEY = "opengpt-brain-chat-model";

const STARTER_PROMPTS = [
	"Audit my Second Brain and remove duplicate or outdated entries",
	"Summarize what you know about me and my active projects",
	"Find conflicting decisions and keep only the latest",
];

function loadSavedBrainModel(): string {
	if (typeof window === "undefined") return "";
	try {
		return window.localStorage.getItem(BRAIN_MODEL_STORAGE_KEY) ?? "";
	} catch {
		return "";
	}
}

export function BrainChatModal({
	open,
	onClose,
	entryCount,
	onBrainChanged,
}: BrainChatModalProps) {
	const settings = useSettingsStore((s) => s.settings);
	const [providers, setProviders] = useState<ProviderInfo[]>([]);
	const [models, setModels] = useState<ModelProfile[]>([]);
	const [selectedKey, setSelectedKey] = useState<string>(loadSavedBrainModel);
	const [pickerOpen, setPickerOpen] = useState(false);
	const [pickerQuery, setPickerQuery] = useState("");
	const [loadingModels, setLoadingModels] = useState(false);
	const [modelLoadError, setModelLoadError] = useState<string | null>(null);
	const [messages, setMessages] = useState<BrainChatMessage[]>([]);
	const [input, setInput] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const listEndRef = useRef<HTMLDivElement>(null);

	const loadModels = async (refresh = false) => {
		const blacklist = settings?.blacklistedModels ?? [];
		setLoadingModels(true);
		setModelLoadError(null);
		try {
			let res = await fetchModels(refresh);
			let enabled = res.models.filter((m) => {
				if (!m.enabled) return false;
				const full = `${m.providerId}:${m.id}`;
				return !blacklist.includes(full) && !blacklist.includes(m.id);
			});
			// If cached catalog returned 0 enabled models, force one live refresh
			if (enabled.length === 0 && !refresh) {
				res = await fetchModels(true);
				enabled = res.models.filter((m) => {
					if (!m.enabled) return false;
					const full = `${m.providerId}:${m.id}`;
					return !blacklist.includes(full) && !blacklist.includes(m.id);
				});
			}
			setProviders(res.providers);
			setModels(enabled);
			setSelectedKey((prev) => {
				if (prev && enabled.some((m) => `${m.providerId}:${m.id}` === prev)) {
					return prev;
				}
				const saved = loadSavedBrainModel();
				if (saved && enabled.some((m) => `${m.providerId}:${m.id}` === saved)) {
					return saved;
				}
				const defMatch = enabled.find(
					(m) =>
						m.providerId === settings?.defaultProviderId &&
						m.id === settings?.defaultModelId,
				);
				const chosen =
					defMatch ?? enabled.find((m) => m.isFree) ?? enabled[0];
				return chosen ? `${chosen.providerId}:${chosen.id}` : "";
			});
		} catch (err) {
			setModelLoadError(
				err instanceof Error ? err.message : "Failed to load models.",
			);
		} finally {
			setLoadingModels(false);
		}
	};

	useEffect(() => {
		if (!open) return;
		void loadModels(false);
	}, [open, settings?.blacklistedModels, settings?.defaultProviderId, settings?.defaultModelId]);

	useEffect(() => {
		listEndRef.current?.scrollIntoView({ behavior: "smooth" });
	}, [messages, busy]);

	if (!open) return null;

	const selectedModel = models.find(
		(m) => `${m.providerId}:${m.id}` === selectedKey,
	);
	const q = pickerQuery.trim().toLowerCase();

	const chooseModel = (m: ModelProfile) => {
		const key = `${m.providerId}:${m.id}`;
		setSelectedKey(key);
		setPickerOpen(false);
		setPickerQuery("");
		try {
			window.localStorage.setItem(BRAIN_MODEL_STORAGE_KEY, key);
		} catch {
			// ignore
		}
	};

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
			aria-label="Second Brain Manager"
			className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-[2px] sm:p-6"
			onClick={onClose}
		>
			<div
				className="flex h-[82vh] max-h-[700px] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--popover-border)] bg-[var(--surface-popover)] shadow-2xl"
				onClick={(e) => e.stopPropagation()}
			>
				{/* Clean ChatGPT-style Header */}
				<div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 px-4 py-2.5">
					<div className="flex min-w-0 items-center gap-2">
						<Popover open={pickerOpen} onOpenChange={setPickerOpen}>
							<PopoverTrigger asChild>
								<button
									type="button"
									className="inline-flex h-8 max-w-[260px] items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-foreground transition-colors hover:bg-[var(--sidebar-hover)]"
								>
									<span className="truncate">
										{selectedModel ? selectedModel.displayName : "Select model"}
									</span>
									<ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
								</button>
							</PopoverTrigger>
							<PopoverContent
								align="start"
								className="z-[60] max-h-[60vh] w-80 overflow-y-auto rounded-2xl border-[var(--popover-border)] bg-[var(--surface-popover)] p-2 shadow-2xl"
							>
								<div className="sticky top-0 z-10 mb-2 flex items-center gap-1.5 bg-[var(--surface-popover)]">
									<input
										type="search"
										value={pickerQuery}
										onChange={(e) => setPickerQuery(e.target.value)}
										placeholder="Search enabled models…"
										aria-label="Search Brain Chat models"
										className="min-w-0 flex-1 rounded-xl border border-border bg-background px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
									/>
									<button
										type="button"
										disabled={loadingModels}
										onClick={() => void loadModels(true)}
										title="Refresh models"
										aria-label="Refresh models"
										className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-[var(--sidebar-hover)] hover:text-foreground disabled:opacity-40"
									>
										<RefreshCw className={cn("size-3.5", loadingModels && "animate-spin")} />
									</button>
								</div>
								{modelLoadError ? (
									<p className="px-2 py-2 text-xs text-rose-500">
										{modelLoadError}
									</p>
								) : null}
								{loadingModels && models.length === 0 ? (
									<p className="px-2 py-3 text-xs text-muted-foreground">
										Loading enabled models…
									</p>
								) : models.length === 0 ? (
									<p className="px-2 py-3 text-xs text-muted-foreground">
										No enabled models found. Check Settings → Providers &amp; Keys.
									</p>
								) : (
									<div className="space-y-2">
										{providers.map((provider) => {
											const list = models.filter((m) => {
												if (m.providerId !== provider.id) return false;
												if (!q) return true;
												return `${m.displayName} ${m.id} ${provider.name}`
													.toLowerCase()
													.includes(q);
											});
											if (list.length === 0) return null;
											return (
												<div key={provider.id}>
													<div className="px-2 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
														{provider.name}
													</div>
													<div className="space-y-0.5">
														{list.map((m) => {
															const key = `${m.providerId}:${m.id}`;
															const active = key === selectedKey;
															return (
																<button
																	key={key}
																	type="button"
																	onClick={() => chooseModel(m)}
																	className={cn(
																		"flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--sidebar-hover)]",
																		active && "bg-[var(--sidebar-active)]",
																	)}
																>
																	<span className="min-w-0 flex-1 truncate font-medium text-foreground">
																		{m.displayName}
																	</span>
																	{m.isFree ? (
																		<span className="shrink-0 rounded-full bg-emerald-500/15 px-1.5 py-px text-[9.5px] font-semibold text-emerald-600 dark:text-emerald-400">
																			Free
																		</span>
																	) : null}
																	{active ? (
																		<Check className="size-3.5 shrink-0 text-foreground" />
																	) : null}
																</button>
															);
														})}
													</div>
												</div>
											);
										})}
									</div>
								)}
							</PopoverContent>
						</Popover>
						<span className="hidden text-xs text-muted-foreground sm:inline">
							· Brain Manager ({entryCount})
						</span>
					</div>

					<div className="flex shrink-0 items-center gap-1">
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
				<div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
					{messages.length === 0 ? (
						<div className="flex h-full flex-col items-center justify-center gap-4 text-center">
							<div className="max-w-md space-y-1">
								<p className="text-lg font-semibold tracking-tight text-foreground">
									Curate your Second Brain
								</p>
								<p className="text-xs text-muted-foreground">
									Choose any model in the top left to audit, merge, organize, or remove entries.
								</p>
							</div>
							<div className="flex max-w-lg flex-wrap justify-center gap-2">
								{STARTER_PROMPTS.map((p) => (
									<button
										key={p}
										type="button"
										disabled={!selectedModel || busy}
										onClick={() => void sendPrompt(p)}
										className="rounded-full border border-border px-3.5 py-2 text-xs text-foreground transition-colors hover:bg-[var(--sidebar-hover)] disabled:opacity-40"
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
									"flex flex-col gap-1.5",
									msg.role === "user" ? "items-end" : "items-start",
								)}
							>
								{msg.role === "user" ? (
									<div className="max-w-[82%] rounded-[20px] bg-[var(--surface-bubble)] px-4 py-2 text-[13.5px] leading-relaxed text-foreground">
										{msg.content}
									</div>
								) : (
									<div className="w-full text-[13.5px] leading-relaxed text-foreground">
										<Response>{msg.content}</Response>
									</div>
								)}
								{msg.actionsApplied && msg.actionsApplied.length > 0 ? (
									<div className="flex flex-wrap gap-1.5 pt-0.5">
										{msg.actionsApplied.map((act, i) => (
											<span
												key={`${msg.id}-act-${i}`}
												className="rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10.5px] font-medium text-emerald-700 dark:text-emerald-300"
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
					{error ? (
						<p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500 dark:text-rose-300">
							{error}
						</p>
					) : null}
					<div ref={listEndRef} />
				</div>

				{/* Composer */}
				<form
					onSubmit={(e) => {
						e.preventDefault();
						void sendPrompt();
					}}
					className="border-t border-border/80 px-4 py-3"
				>
					<div className="flex items-center gap-2 rounded-full border border-[var(--composer-border)] bg-[var(--surface-composer)] px-3.5 py-1.5">
						<input
							type="text"
							value={input}
							onChange={(e) => setInput(e.target.value)}
							placeholder="Ask to clean up, merge, add, or remove memories…"
							disabled={busy}
							className="min-w-0 flex-1 bg-transparent py-1 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
						/>
						<button
							type="submit"
							disabled={busy || !input.trim() || !selectedModel}
							aria-label="Send"
							className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground text-background transition-opacity hover:opacity-90 disabled:opacity-35"
						>
							<Send className="size-3.5" />
						</button>
					</div>
				</form>
			</div>
		</div>
	);
}
