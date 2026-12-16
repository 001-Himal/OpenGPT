"use client";

import { useEffect, useState } from "react";
import {
	Ban,
	Check,
	ChevronDown,
	Eye,
	RotateCcw,
	Settings2,
	SlidersHorizontal,
	Sparkles,
	Timer,
	Wrench,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
import { fetchModels, type ModelsResponse } from "@/lib/models-client";
import type { ModelProfile } from "@/lib/providers/types";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/stores/chat-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useUiStore } from "@/stores/ui-store";

export interface ModelSelectorProps {
	/** Conversation mode: selecting updates that conversation's model.
	 *  Omitted (home): selecting updates the settings defaults. */
	conversationId?: string;
}

const TIMEOUT_OPTIONS = [
	{ value: 3, label: "3s" },
	{ value: 5, label: "5s" },
	{ value: 10, label: "10s" },
	{ value: 15, label: "15s" },
	{ value: 0, label: "Off" },
] as const;

function isBlacklisted(
	blacklist: string[],
	providerId: string | undefined,
	modelId: string | undefined,
): boolean {
	if (!modelId || blacklist.length === 0) return false;
	const fullKey = providerId ? `${providerId}:${modelId}` : modelId;
	return blacklist.includes(fullKey) || blacklist.includes(modelId);
}

function disabledReason(
	model: ModelProfile,
	providerConfigured: boolean | undefined,
): string | null {
	if (model.enabled) return null;
	if (!providerConfigured) return "Add API key";
	if (!model.isFree) return "Paid — enable in Settings";
	return null;
}

function useActiveModelContext(conversationId?: string) {
	const conversations = useChatStore((s) => s.conversations);
	const settings = useSettingsStore((s) => s.settings);

	const conversation = conversationId
		? conversations.find((c) => c.id === conversationId)
		: undefined;
	const currentProviderId = conversationId
		? conversation?.providerId
		: (settings?.defaultProviderId ?? undefined);
	const currentModelId = conversationId
		? conversation?.modelId
		: (settings?.defaultModelId ?? undefined);

	const fallbackLabel = currentModelId
		? currentModelId
				.replace(/^[^/]+\//, "")
				.replace(/:free$/i, "")
				.replace(/-free$/i, "")
		: "Select model";

	return {
		currentProviderId,
		currentModelId,
		fallbackLabel,
		blacklist: settings?.blacklistedModels ?? [],
		autoSwitchSec: settings?.autoSwitchTimeoutSec ?? 10,
		paidEnabled: settings?.paidModelsEnabled ?? false,
	};
}

/**
 * ChatGPT-styled header model selector pill.
 */
export function ModelSelector({ conversationId }: ModelSelectorProps) {
	const [data, setData] = useState<ModelsResponse | null>(null);
	const [open, setOpen] = useState(false);
	const [search, setSearch] = useState("");
	const [freeOnly, setFreeOnly] = useState(true);
	const [showBlocked, setShowBlocked] = useState(false);

	const setConversationModel = useChatStore((s) => s.setConversationModel);
	const saveSettings = useSettingsStore((s) => s.save);
	const openSettings = useUiStore((s) => s.openSettings);

	const {
		currentProviderId,
		currentModelId,
		fallbackLabel,
		blacklist,
		paidEnabled,
	} = useActiveModelContext(conversationId);

	useEffect(() => {
		let cancelled = false;
		fetchModels()
			.then((result) => {
				if (!cancelled) setData(result);
			})
			.catch(() => {
				if (!cancelled) setData({ providers: [], models: [] });
			});
		return () => {
			cancelled = true;
		};
	}, [open, currentProviderId, currentModelId]);

	const models = data?.models ?? [];
	const currentModel =
		models.find(
			(m) =>
				m.id === currentModelId &&
				(currentProviderId === undefined ||
					m.providerId === currentProviderId),
		) ?? models.find((m) => m.id === currentModelId);
	const label = currentModel?.displayName ?? fallbackLabel;

	function handleSelect(model: ModelProfile): void {
		if (!model.enabled) return;
		setOpen(false);
		if (conversationId) {
			void setConversationModel(conversationId, model.providerId, model.id);
		} else {
			void saveSettings({
				defaultProviderId: model.providerId,
				defaultModelId: model.id,
			});
		}
	}

	function handleUnblockModel(key: string): void {
		void saveSettings({
			blacklistedModels: blacklist.filter((entry) => entry !== key),
		});
	}

	const query = search.trim().toLowerCase();

	return (
		<Popover
			open={open}
			onOpenChange={(next) => {
				setOpen(next);
				if (!next) {
					setSearch("");
					setShowBlocked(false);
				}
			}}
		>
			<PopoverTrigger asChild>
				<Button
					type="button"
					variant="ghost"
					className="h-9 max-w-full justify-start gap-1.5 rounded-xl px-2.5 text-[15px] font-semibold text-foreground hover:bg-[var(--sidebar-hover)]"
				>
					<span className="truncate">{label}</span>
					<ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
				</Button>
			</PopoverTrigger>
			<PopoverContent
				align="start"
				className="max-h-[70dvh] w-80 overflow-y-auto rounded-2xl border-[var(--popover-border)] bg-[var(--surface-popover)] p-2 shadow-2xl"
			>
				<div className="sticky top-0 z-10 mb-2 flex items-center gap-1.5 bg-[var(--surface-popover)] pb-1">
					<input
						type="search"
						value={search}
						onChange={(e) => setSearch(e.target.value)}
						placeholder="Search models…"
						aria-label="Search models"
						className="min-w-0 flex-1 rounded-xl border border-border bg-background px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
					/>
					<button
						type="button"
						onClick={() => {
							setShowBlocked(false);
							setFreeOnly((v) => !v);
						}}
						className={cn(
							"shrink-0 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors",
							freeOnly && !showBlocked
								? "border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
								: "border-border text-muted-foreground hover:text-foreground",
						)}
					>
						Free
					</button>
					{blacklist.length > 0 ? (
						<button
							type="button"
							onClick={() => setShowBlocked((v) => !v)}
							title="View and unblock blacklisted models"
							className={cn(
								"shrink-0 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors",
								showBlocked
									? "border-rose-500/40 bg-rose-500/15 text-rose-400"
									: "border-border text-muted-foreground hover:text-foreground",
							)}
						>
							Blocked ({blacklist.length})
						</button>
					) : null}
				</div>

				{showBlocked ? (
					<div className="space-y-1.5 py-1">
						<p className="px-2 text-[11px] text-muted-foreground">
							Blocked models are never selected or used by the auto-router.
						</p>
						{blacklist.map((entry) => (
							<div
								key={entry}
								className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-background/50 px-2.5 py-2"
							>
								<span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
									{entry}
								</span>
								<button
									type="button"
									onClick={() => handleUnblockModel(entry)}
									className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border px-2 py-1 text-[11px] font-medium text-foreground hover:bg-[var(--sidebar-hover)]"
								>
									<RotateCcw className="size-3" />
									Unblock
								</button>
							</div>
						))}
					</div>
				) : data === null ? (
					<p className="px-2.5 py-3 text-sm text-muted-foreground">
						Loading models…
					</p>
				) : data.providers.length === 0 ? (
					<p className="px-2.5 py-3 text-sm text-muted-foreground">
						No models available
					</p>
				) : (
					<div className="space-y-2">
						{data.providers.map((provider) => {
							const providerModels = models.filter((m) => {
								if (m.providerId !== provider.id) return false;
								if (isBlacklisted(blacklist, m.providerId, m.id)) return false;
								if (freeOnly && !m.isFree && m.providerId !== "opencode") return false;
								if (!paidEnabled && !m.isFree && !m.enabled) return false;
								if (query) {
									const hay = `${m.displayName} ${m.id} ${provider.name}`.toLowerCase();
									if (!hay.includes(query)) return false;
								}
								return true;
							});
							if (query && providerModels.length === 0) return null;
							return (
								<section key={provider.id}>
									<div className="flex items-center justify-between gap-2 px-2.5 pb-1 pt-1.5">
										<span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
											{provider.name}
										</span>
										{!provider.configured ? (
											<span className="rounded-full border border-border px-1.5 py-px text-[10px] font-medium text-muted-foreground">
												Not configured
											</span>
										) : null}
									</div>
									{providerModels.length === 0 ? (
										<p className="px-2.5 py-1.5 text-xs text-muted-foreground">
											No models
										</p>
									) : (
										<div className="space-y-0.5">
											{providerModels.map((model) => {
												const reason = disabledReason(
													model,
													provider.configured,
												);
												const isCurrent =
													model.id === currentModelId &&
													model.providerId === currentProviderId;
												return (
													<button
														key={`${model.providerId}:${model.id}`}
														type="button"
														disabled={!model.enabled}
														aria-current={isCurrent ? "true" : undefined}
														onClick={() => handleSelect(model)}
														className={cn(
															"flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[13.5px] transition-colors hover:bg-[var(--sidebar-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent",
															isCurrent && "bg-[var(--sidebar-active)]",
														)}
													>
														<div className="min-w-0 flex-1">
															<div className="truncate font-medium text-foreground">
																{model.displayName}
															</div>
															{model.contextWindow ? (
																<div className="text-[11px] text-muted-foreground">
																	{Math.round(model.contextWindow / 1000)}k context
																</div>
															) : null}
														</div>
														{model.capabilities.vision ? (
															<span title="Vision" className="shrink-0 text-muted-foreground">
																<Eye className="size-3.5" aria-hidden="true" />
															</span>
														) : null}
														{model.capabilities.toolCalling ? (
															<span
																title="Tool calling"
																className="shrink-0 text-muted-foreground"
															>
																<Wrench className="size-3.5" aria-hidden="true" />
															</span>
														) : null}
														{model.capabilities.reasoning ? (
															<span
																title="Reasoning"
																className="shrink-0 text-muted-foreground"
															>
																<Sparkles className="size-3.5" aria-hidden="true" />
															</span>
														) : null}
														{model.isFree ? (
															<span className="shrink-0 rounded-full bg-green-500/15 px-1.5 py-px text-[10px] font-semibold text-green-600 dark:text-green-400">
																Free
															</span>
														) : (
															<span className="shrink-0 rounded-full bg-amber-500/15 px-1.5 py-px text-[10px] font-semibold text-amber-600 dark:text-amber-400">
																Paid
															</span>
														)}
														{isCurrent ? (
															<Check
																className="size-4 shrink-0 text-foreground"
																aria-hidden="true"
															/>
														) : null}
														{reason ? (
															<span className="shrink-0 text-[11px] text-muted-foreground">
																{reason}
															</span>
														) : null}
													</button>
												);
											})}
										</div>
									)}
								</section>
							);
						})}

						<div className="border-t border-border pt-1.5">
							<button
								type="button"
								onClick={() => {
									setOpen(false);
									openSettings("providers");
								}}
								className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-muted-foreground transition-colors hover:bg-[var(--sidebar-hover)] hover:text-foreground"
							>
								<Settings2 className="size-3.5" />
								<span>Configure OpenCode & provider keys</span>
							</button>
						</div>
					</div>
				)}
			</PopoverContent>
		</Popover>
	);
}

/**
 * Compact top-right Model Settings icon button opening a quick popover with:
 * 1) Blacklist current model (and view/unblock blocked models)
 * 2) Auto-switch wait timeout (3s / 5s / 10s / 15s / Off)
 */
export function ModelRouterSettingsButton({
	conversationId,
}: {
	conversationId?: string;
}) {
	const [open, setOpen] = useState(false);
	const [models, setModels] = useState<ModelProfile[]>([]);
	const setConversationModel = useChatStore((s) => s.setConversationModel);
	const saveSettings = useSettingsStore((s) => s.save);

	const {
		currentProviderId,
		currentModelId,
		fallbackLabel,
		blacklist,
		autoSwitchSec,
	} = useActiveModelContext(conversationId);

	useEffect(() => {
		if (!open) return;
		let cancelled = false;
		fetchModels()
			.then((res) => {
				if (!cancelled) setModels(res.models);
			})
			.catch(() => undefined);
		return () => {
			cancelled = true;
		};
	}, [open]);

	const activeProfile =
		models.find(
			(m) =>
				m.id === currentModelId &&
				(currentProviderId === undefined || m.providerId === currentProviderId),
		) ?? models.find((m) => m.id === currentModelId);
	const currentLabel = activeProfile?.displayName ?? fallbackLabel;

	async function handleBlockCurrent(): Promise<void> {
		if (!currentModelId) return;
		const settingsState = useSettingsStore.getState().settings;
		const key = currentProviderId
			? `${currentProviderId}:${currentModelId}`
			: currentModelId;
		const nextBlacklist = Array.from(new Set([...blacklist, key]));

		let pool = models;
		if (pool.length === 0) {
			try {
				const fresh = await fetchModels();
				pool = fresh.models;
				setModels(pool);
			} catch {
				pool = [];
			}
		}

		const replacement =
			pool.find(
				(m) =>
					m.enabled &&
					m.isFree &&
					!isBlacklisted(nextBlacklist, m.providerId, m.id) &&
					!(m.providerId === currentProviderId && m.id === currentModelId),
			) ??
			pool.find(
				(m) =>
					m.enabled &&
					!isBlacklisted(nextBlacklist, m.providerId, m.id) &&
					!(m.providerId === currentProviderId && m.id === currentModelId),
			);

		const defaultIsBlocked = isBlacklisted(
			nextBlacklist,
			settingsState?.defaultProviderId ?? undefined,
			settingsState?.defaultModelId ?? undefined,
		);

		await saveSettings({
			blacklistedModels: nextBlacklist,
			...((!conversationId || defaultIsBlocked) && replacement
				? {
						defaultProviderId: replacement.providerId,
						defaultModelId: replacement.id,
					}
				: defaultIsBlocked
					? {
							defaultProviderId: null,
							defaultModelId: null,
						}
					: {}),
		});

		if (conversationId && replacement) {
			await setConversationModel(
				conversationId,
				replacement.providerId,
				replacement.id,
			);
		}
		setOpen(false);
	}

	function handleUnblock(key: string): void {
		void saveSettings({
			blacklistedModels: blacklist.filter((entry) => entry !== key),
		});
	}

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<button
					type="button"
					aria-label="Model settings"
					title="Model settings (Blacklist & Auto-switch)"
					className={cn(
						"inline-flex size-9 items-center justify-center rounded-lg transition-colors",
						open
							? "bg-[var(--sidebar-active)] text-foreground"
							: "text-muted-foreground hover:bg-[var(--sidebar-hover)] hover:text-foreground",
					)}
				>
					<SlidersHorizontal className="size-[18px]" />
				</button>
			</PopoverTrigger>
			<PopoverContent
				align="end"
				className="w-72 space-y-3 rounded-2xl border-[var(--popover-border)] bg-[var(--surface-popover)] p-3.5 shadow-2xl"
			>
				{/* Setting 1: Blacklist current model */}
				<div className="space-y-1.5">
					<div className="flex items-center justify-between gap-2">
						<span className="text-xs font-semibold text-foreground">
							Blacklist model
						</span>
						{blacklist.length > 0 ? (
							<span className="text-[10px] text-muted-foreground">
								{blacklist.length} blocked
							</span>
						) : null}
					</div>
					<p className="text-[11px] text-muted-foreground">
						Never use or auto-route to{" "}
						<span className="font-medium text-foreground">{currentLabel}</span>.
					</p>
					<button
						type="button"
						disabled={!currentModelId}
						onClick={() => void handleBlockCurrent()}
						className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-400 transition-colors hover:bg-rose-500/20 disabled:opacity-40"
					>
						<Ban className="size-3.5" />
						Block {currentLabel}
					</button>

					{blacklist.length > 0 ? (
						<div className="max-h-24 space-y-1 overflow-y-auto pt-1">
							{blacklist.map((entry) => (
								<div
									key={entry}
									className="flex items-center justify-between gap-2 rounded-lg bg-background/60 px-2 py-1 text-[11px]"
								>
									<span className="min-w-0 flex-1 truncate text-muted-foreground">
										{entry}
									</span>
									<button
										type="button"
										onClick={() => handleUnblock(entry)}
										className="shrink-0 text-[10px] font-medium text-foreground hover:underline"
									>
										Unblock
									</button>
								</div>
							))}
						</div>
					) : null}
				</div>

				{/* Setting 2: Auto-switch timeout */}
				<div className="space-y-1.5 border-t border-border pt-3">
					<div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
						<Timer className="size-3.5 text-muted-foreground" />
						<span>Auto-switch if no response</span>
					</div>
					<p className="text-[11px] text-muted-foreground">
						Wait before switching to a fallback model when a model stalls.
					</p>
					<div className="grid grid-cols-5 gap-1 pt-0.5">
						{TIMEOUT_OPTIONS.map((opt) => {
							const active = autoSwitchSec === opt.value;
							return (
								<button
									key={opt.value}
									type="button"
									onClick={() =>
										void saveSettings({ autoSwitchTimeoutSec: opt.value })
									}
									className={cn(
										"rounded-lg border py-1.5 text-[11px] font-medium transition-colors",
										active
											? "border-foreground bg-foreground text-background"
											: "border-border bg-background/50 text-muted-foreground hover:text-foreground",
									)}
								>
									{opt.label}
								</button>
							);
						})}
					</div>
				</div>
			</PopoverContent>
		</Popover>
	);
}
