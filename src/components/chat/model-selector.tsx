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
import { getDesktopApi, type ModelHealthInfo } from "@/lib/desktop";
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

	const rawTimeout = settings?.autoSwitchTimeoutSec ?? 10;
	const autoRouterEnabled =
		(settings?.autoRouterEnabled ?? true) && rawTimeout > 0;

	return {
		currentProviderId,
		currentModelId,
		fallbackLabel,
		blacklist: settings?.blacklistedModels ?? [],
		autoRouterEnabled,
		autoSwitchSec: rawTimeout > 0 ? rawTimeout : 10,
		paidEnabled: settings?.paidModelsEnabled ?? false,
	};
}

async function addModelToBlacklist(opts: {
	targetProviderId?: string;
	targetModelId: string;
	currentProviderId?: string;
	currentModelId?: string;
	conversationId?: string;
	pool: ModelProfile[];
	setConversationModel: (
		conversationId: string,
		providerId: string,
		modelId: string,
	) => Promise<void>;
	saveSettings: (patch: {
		blacklistedModels?: string[];
		defaultProviderId?: string | null;
		defaultModelId?: string | null;
	}) => Promise<void>;
}): Promise<{ pool: ModelProfile[]; hasReplacement: boolean }> {
	const settingsState = useSettingsStore.getState().settings;
	const existingBlacklist = settingsState?.blacklistedModels ?? [];
	const key = opts.targetProviderId
		? `${opts.targetProviderId}:${opts.targetModelId}`
		: opts.targetModelId;
	const nextBlacklist = Array.from(new Set([...existingBlacklist, key]));

	let pool = opts.pool;
	if (pool.length === 0) {
		try {
			const fresh = await fetchModels();
			pool = fresh.models;
		} catch {
			pool = [];
		}
	}

	const replacement =
		pool.find(
			(m) =>
				m.enabled &&
				m.isFree &&
				!isBlacklisted(nextBlacklist, m.providerId, m.id),
		) ??
		pool.find(
			(m) => m.enabled && !isBlacklisted(nextBlacklist, m.providerId, m.id),
		);

	const blockingCurrent =
		opts.targetModelId === opts.currentModelId &&
		(opts.targetProviderId === undefined ||
			opts.currentProviderId === undefined ||
			opts.targetProviderId === opts.currentProviderId);

	const defaultIsBlocked = isBlacklisted(
		nextBlacklist,
		settingsState?.defaultProviderId ?? undefined,
		settingsState?.defaultModelId ?? undefined,
	);

	await opts.saveSettings({
		blacklistedModels: nextBlacklist,
		...((blockingCurrent && !opts.conversationId) || defaultIsBlocked
			? replacement
				? {
						defaultProviderId: replacement.providerId,
						defaultModelId: replacement.id,
					}
				: {
						defaultProviderId: null,
						defaultModelId: null,
					}
			: {}),
	});

	if (blockingCurrent && opts.conversationId && replacement) {
		await opts.setConversationModel(
			opts.conversationId,
			replacement.providerId,
			replacement.id,
		);
	}

	return { pool, hasReplacement: Boolean(replacement) };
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

	async function handleBlockModel(model: ModelProfile): Promise<void> {
		const res = await addModelToBlacklist({
			targetProviderId: model.providerId,
			targetModelId: model.id,
			currentProviderId,
			currentModelId,
			conversationId,
			pool: models,
			setConversationModel,
			saveSettings,
		});
		if (res.pool.length > 0 && models.length === 0) {
			setData((prev) =>
				prev ? { ...prev, models: res.pool } : { providers: [], models: res.pool },
			);
		}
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
					data-model-selector-trigger="true"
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
													<div
														key={`${model.providerId}:${model.id}`}
														className={cn(
															"group flex w-full items-center gap-1 rounded-xl pr-1 transition-colors hover:bg-[var(--sidebar-hover)]",
															isCurrent && "bg-[var(--sidebar-active)]",
														)}
													>
														<button
															type="button"
															disabled={!model.enabled}
															aria-current={isCurrent ? "true" : undefined}
															onClick={() => handleSelect(model)}
															className="flex min-w-0 flex-1 items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[13.5px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30 disabled:cursor-not-allowed disabled:opacity-50"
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
														{model.enabled ? (
															<button
																type="button"
																title={`Block ${model.displayName}`}
																aria-label={`Block ${model.displayName}`}
																onClick={(e) => {
																	e.stopPropagation();
																	void handleBlockModel(model);
																}}
																className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground opacity-60 transition-colors hover:bg-rose-500/15 hover:text-rose-400 hover:opacity-100 group-hover:opacity-100"
															>
																<Ban className="size-3.5" />
															</button>
														) : null}
													</div>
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
 * 1) Auto-router On/Off toggle + strict fallback wait timeout (3s / 5s / 10s / 15s)
 * 2) Unlimited model blacklist (block current, pick & block any model, view/unblock all)
 */
export function ModelRouterSettingsButton({
	conversationId,
}: {
	conversationId?: string;
}) {
	const [open, setOpen] = useState(false);
	const [models, setModels] = useState<ModelProfile[]>([]);
	const [showPicker, setShowPicker] = useState(false);
	const [pickerQuery, setPickerQuery] = useState("");
	const [health, setHealth] = useState<ModelHealthInfo>({ cooldowns: [] });
	const [hasGroqOrGemini, setHasGroqOrGemini] = useState(true);
	const setConversationModel = useChatStore((s) => s.setConversationModel);
	const saveSettings = useSettingsStore((s) => s.save);
	const openSettings = useUiStore((s) => s.openSettings);

	const {
		currentProviderId,
		currentModelId,
		fallbackLabel,
		blacklist,
		autoRouterEnabled,
		autoSwitchSec,
	} = useActiveModelContext(conversationId);

	useEffect(() => {
		if (!open) return;
		let cancelled = false;
		fetchModels()
			.then((res) => {
				if (cancelled) return;
				setModels(res.models);
				const configured = res.providers.some(
					(p) => (p.id === "groq" || p.id === "gemini") && p.configured,
				);
				setHasGroqOrGemini(configured);
			})
			.catch(() => undefined);
		getDesktopApi()
			.getModelHealth()
			.then((h) => {
				if (!cancelled) setHealth(h);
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
	const currentAlreadyBlocked = isBlacklisted(
		blacklist,
		currentProviderId,
		currentModelId,
	);

	async function handleBlockCurrent(): Promise<void> {
		if (!currentModelId || currentAlreadyBlocked) return;
		const res = await addModelToBlacklist({
			targetProviderId: currentProviderId,
			targetModelId: currentModelId,
			currentProviderId,
			currentModelId,
			conversationId,
			pool: models,
			setConversationModel,
			saveSettings,
		});
		if (res.pool.length > 0 && models.length === 0) {
			setModels(res.pool);
		}
	}

	async function handleBlockSpecific(model: ModelProfile): Promise<void> {
		const res = await addModelToBlacklist({
			targetProviderId: model.providerId,
			targetModelId: model.id,
			currentProviderId,
			currentModelId,
			conversationId,
			pool: models,
			setConversationModel,
			saveSettings,
		});
		if (res.pool.length > 0 && models.length === 0) {
			setModels(res.pool);
		}
	}

	function handleUnblock(key: string): void {
		void saveSettings({
			blacklistedModels: blacklist.filter((entry) => entry !== key),
		});
	}

	function handleUnblockAll(): void {
		void saveSettings({ blacklistedModels: [] });
	}

	const trimmedPicker = pickerQuery.trim().toLowerCase();
	const blockableModels = models.filter((m) => {
		if (!m.enabled) return false;
		if (isBlacklisted(blacklist, m.providerId, m.id)) return false;
		if (!trimmedPicker) return true;
		return `${m.displayName} ${m.id} ${m.providerId}`
			.toLowerCase()
			.includes(trimmedPicker);
	});

	return (
		<Popover
			open={open}
			onOpenChange={(next) => {
				setOpen(next);
				if (!next) {
					setShowPicker(false);
					setPickerQuery("");
				}
			}}
		>
			<PopoverTrigger asChild>
				<button
					type="button"
					aria-label="Model settings"
					title={
						autoRouterEnabled
							? `Model settings (Auto-router On · ${autoSwitchSec}s · ${blacklist.length} blocked)`
							: `Model settings (Auto-router Off · ${blacklist.length} blocked)`
					}
					className={cn(
						"relative inline-flex size-9 items-center justify-center rounded-lg transition-colors",
						open
							? "bg-[var(--sidebar-active)] text-foreground"
							: "text-muted-foreground hover:bg-[var(--sidebar-hover)] hover:text-foreground",
					)}
				>
					<SlidersHorizontal className="size-[18px]" />
					{!autoRouterEnabled ? (
						<span
							aria-hidden="true"
							className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-amber-400"
						/>
					) : null}
				</button>
			</PopoverTrigger>
			<PopoverContent
				align="end"
				className="max-h-[82dvh] w-80 space-y-3 overflow-y-auto rounded-2xl border-[var(--popover-border)] bg-[var(--surface-popover)] p-3.5 shadow-2xl"
			>
				{/* Setting 1: Auto-router toggle & wait timeout */}
				<div className="space-y-2">
					<div className="flex items-center justify-between gap-2">
						<div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
							<Timer className="size-3.5 text-muted-foreground" />
							<span>Auto-router</span>
						</div>
						<button
							type="button"
							role="switch"
							aria-checked={autoRouterEnabled}
							aria-label="Toggle auto-router"
							onClick={() =>
								void saveSettings({ autoRouterEnabled: !autoRouterEnabled })
							}
							className={cn(
								"inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors",
								autoRouterEnabled
									? "border-emerald-500/40 bg-emerald-500/15 text-emerald-500 dark:text-emerald-400"
									: "border-border bg-background/60 text-muted-foreground hover:text-foreground",
							)}
						>
							<span
								className={cn(
									"size-1.5 rounded-full",
									autoRouterEnabled ? "bg-emerald-400" : "bg-muted-foreground",
								)}
							/>
							{autoRouterEnabled ? "On" : "Off"}
						</button>
					</div>
					<p className="text-[11px] text-muted-foreground">
						{autoRouterEnabled
							? "Always waits the full selected time before switching on stalls or errors."
							: "Auto-router is off — stays strictly on your selected model."}
					</p>
					<div className="grid grid-cols-4 gap-1 pt-0.5">
						{TIMEOUT_OPTIONS.map((opt) => {
							const active = autoRouterEnabled && autoSwitchSec === opt.value;
							return (
								<button
									key={opt.value}
									type="button"
									onClick={() =>
										void saveSettings({
											autoRouterEnabled: true,
											autoSwitchTimeoutSec: opt.value,
										})
									}
									className={cn(
										"rounded-lg border py-1.5 text-[11px] font-medium transition-colors",
										active
											? "border-foreground bg-foreground text-background"
											: autoRouterEnabled
												? "border-border bg-background/50 text-muted-foreground hover:text-foreground"
												: "border-border/60 bg-background/30 text-muted-foreground/60 hover:text-foreground",
									)}
								>
									{opt.label}
								</button>
							);
						})}
					</div>

					{/* Provider health & cooldown readout */}
					<div className="rounded-xl border border-border/70 bg-background/40 px-2.5 py-2 text-[11px]">
						<div className="flex items-center justify-between gap-2">
							<span className="flex items-center gap-1.5 font-medium text-foreground">
								<span
									className={cn(
										"size-1.5 rounded-full",
										health.cooldowns.length === 0 ? "bg-emerald-500" : "bg-amber-400",
									)}
								/>
								{health.cooldowns.length === 0
									? "All active pools healthy"
									: `${health.cooldowns.length} pool${health.cooldowns.length === 1 ? "" : "s"} cooling down`}
							</span>
							{health.cooldowns.length > 0 ? (
								<button
									type="button"
									onClick={() => {
										void getDesktopApi()
											.clearModelCooldowns()
											.then(() => setHealth({ cooldowns: [] }));
									}}
									className="text-[10px] font-medium text-muted-foreground hover:text-foreground hover:underline"
								>
									Reset
								</button>
							) : null}
						</div>
						{health.cooldowns.length > 0 ? (
							<div className="mt-1 space-y-0.5 text-[10px] text-muted-foreground">
								{health.cooldowns.slice(0, 4).map((c) => (
									<div key={c.key} className="flex items-center justify-between gap-2">
										<span className="truncate">{c.key}</span>
										<span className="shrink-0 tabular-nums">{c.secondsLeft}s</span>
									</div>
								))}
							</div>
						) : null}
						{!hasGroqOrGemini ? (
							<button
								type="button"
								onClick={() => {
									setOpen(false);
									openSettings("providers");
								}}
								className="mt-1.5 block text-left text-[10px] font-medium text-sky-600 hover:underline dark:text-sky-300"
							>
								Add free Groq / Gemini key for fewer rate limits →
							</button>
						) : null}
					</div>
				</div>

				{/* Setting 2: Unlimited model blacklist */}
				<div className="space-y-2 border-t border-border pt-3">
					<div className="flex items-center justify-between gap-2">
						<span className="text-xs font-semibold text-foreground">
							Blocked models
						</span>
						<div className="flex items-center gap-2">
							{blacklist.length > 0 ? (
								<span className="text-[10px] text-muted-foreground">
									{blacklist.length} blocked
								</span>
							) : null}
							{blacklist.length > 1 ? (
								<button
									type="button"
									onClick={handleUnblockAll}
									className="text-[10px] font-medium text-muted-foreground hover:text-foreground hover:underline"
								>
									Unblock all
								</button>
							) : null}
						</div>
					</div>
					<p className="text-[11px] text-muted-foreground">
						Never select or auto-route to{" "}
						<span className="font-medium text-foreground">{currentLabel}</span>.
					</p>
					<div className="flex items-center gap-1.5">
						<button
							type="button"
							disabled={!currentModelId || currentAlreadyBlocked}
							onClick={() => void handleBlockCurrent()}
							className="flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-400 transition-colors hover:bg-rose-500/20 disabled:opacity-40"
						>
							<Ban className="size-3.5 shrink-0" />
							<span className="truncate">
								{currentAlreadyBlocked
									? "Current model blocked"
									: `Block ${currentLabel}`}
							</span>
						</button>
						<button
							type="button"
							onClick={() => setShowPicker((v) => !v)}
							className={cn(
								"shrink-0 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition-colors",
								showPicker
									? "border-foreground bg-foreground text-background"
									: "border-border bg-background/50 text-muted-foreground hover:text-foreground",
							)}
						>
							{showPicker ? "Done" : "+ More"}
						</button>
					</div>

					{showPicker ? (
						<div className="space-y-1.5 rounded-xl border border-border/70 bg-background/50 p-2">
							<input
								type="search"
								value={pickerQuery}
								onChange={(e) => setPickerQuery(e.target.value)}
								placeholder="Find any model to block…"
								aria-label="Find model to block"
								className="w-full rounded-lg border border-border bg-background px-2 py-1 text-[11px] text-foreground placeholder:text-muted-foreground focus:outline-none"
							/>
							<div className="max-h-40 space-y-1 overflow-y-auto pr-0.5">
								{blockableModels.length === 0 ? (
									<p className="px-1.5 py-1 text-[11px] text-muted-foreground">
										No matching enabled models left.
									</p>
								) : (
									blockableModels.map((m) => (
										<button
											key={`${m.providerId}:${m.id}`}
											type="button"
											onClick={() => void handleBlockSpecific(m)}
											className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-[11px] text-foreground transition-colors hover:bg-rose-500/15 hover:text-rose-400"
										>
											<span className="min-w-0 flex-1 truncate">
												{m.displayName}
											</span>
											<Ban className="size-3 shrink-0 opacity-70" />
										</button>
									))
								)}
							</div>
						</div>
					) : null}

					{blacklist.length > 0 ? (
						<div className="max-h-52 space-y-1 overflow-y-auto pr-0.5 pt-1">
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
			</PopoverContent>
		</Popover>
	);
}
