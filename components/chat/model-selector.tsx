"use client";

import { useEffect, useState } from "react";
import {
	Check,
	ChevronDown,
	Eye,
	Sparkles,
	Wrench,
} from "lucide-react";

import { fetchModels, type ModelsResponse } from "@/lib/models-client";
import type { ModelProfile } from "@/lib/providers/types";
import { useChatStore } from "@/stores/chat-store";
import { useSettingsStore } from "@/stores/settings-store";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";

export interface ModelSelectorProps {
	/** Conversation mode: selecting updates that conversation's model.
	 *  Omitted (home): selecting updates the settings defaults. */
	conversationId?: string;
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

/**
 * Free-first model selector (Task 9 brief), mounted in the AppShell
 * header slot. Current model = the conversation row (conversation mode)
 * or the settings defaults (home mode). Rows are gated ONLY on the
 * server-computed `enabled` flag — paid/not-configured models can never
 * be selected from here.
 */
export function ModelSelector({ conversationId }: ModelSelectorProps) {
	const [data, setData] = useState<ModelsResponse | null>(null);
	const [open, setOpen] = useState(false);
	const conversations = useChatStore((s) => s.conversations);
	const setConversationModel = useChatStore((s) => s.setConversationModel);
	const settings = useSettingsStore((s) => s.settings);
	const saveSettings = useSettingsStore((s) => s.save);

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
	}, []);

	const conversation = conversationId
		? conversations.find((c) => c.id === conversationId)
		: undefined;
	const currentProviderId = conversationId
		? conversation?.providerId
		: (settings?.defaultProviderId ?? undefined);
	const currentModelId = conversationId
		? conversation?.modelId
		: (settings?.defaultModelId ?? undefined);

	const models = data?.models ?? [];
	const currentModel =
		models.find(
			(m) =>
				m.id === currentModelId &&
				(currentProviderId === undefined ||
					m.providerId === currentProviderId),
		) ?? models.find((m) => m.id === currentModelId);
	const label = currentModel?.displayName ?? "Select model";

	function handleSelect(model: ModelProfile): void {
		if (!model.enabled) return;
		setOpen(false);
		if (conversationId) {
			void setConversationModel(
				conversationId,
				model.providerId,
				model.id,
			);
		} else {
			void saveSettings({
				defaultProviderId: model.providerId,
				defaultModelId: model.id,
			});
		}
	}

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<Button
					type="button"
					variant="ghost"
					className="max-w-full justify-start gap-1 font-normal"
				>
					<span className="truncate">{label}</span>
					<ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" />
				</Button>
			</PopoverTrigger>
			<PopoverContent align="start" className="max-h-[70dvh]">
				{data === null ? (
					<p className="px-2 py-3 text-sm text-muted-foreground">
						Loading models…
					</p>
				) : data.providers.length === 0 ? (
					<p className="px-2 py-3 text-sm text-muted-foreground">
						No models available
					</p>
				) : (
					data.providers.map((provider) => {
						const providerModels = models.filter(
							(m) => m.providerId === provider.id,
						);
						return (
							<section key={provider.id} className="mb-2 last:mb-0">
								<div className="flex items-center gap-2 px-2 pb-1 pt-2">
									<span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
										{provider.name}
									</span>
									{!provider.configured ? (
										<span className="rounded-full border border-border px-1.5 py-px text-[10px] font-medium text-muted-foreground">
											Not configured
										</span>
									) : null}
								</div>
								{providerModels.length === 0 ? (
									<p className="px-2 py-1.5 text-sm text-muted-foreground">
										No models
									</p>
								) : (
									providerModels.map((model) => {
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
													"flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent",
												)}
											>
												<span className="min-w-0 flex-1 truncate">
													{model.displayName}
												</span>
												{model.capabilities.vision ? (
													<span title="Vision" className="shrink-0">
														<Eye className="h-3.5 w-3.5" aria-hidden="true" />
													</span>
												) : null}
												{model.capabilities.toolCalling ? (
													<span title="Tool calling" className="shrink-0">
														<Wrench
															className="h-3.5 w-3.5"
															aria-hidden="true"
														/>
													</span>
												) : null}
												{model.capabilities.reasoning ? (
													<span title="Reasoning" className="shrink-0">
														<Sparkles
															className="h-3.5 w-3.5"
															aria-hidden="true"
														/>
													</span>
												) : null}
												{model.isFree ? (
													<span className="shrink-0 rounded-full bg-green-500/15 px-1.5 py-px text-[10px] font-semibold text-green-700 dark:text-green-400">
														Free
													</span>
												) : (
													<span className="shrink-0 rounded-full bg-amber-500/15 px-1.5 py-px text-[10px] font-semibold text-amber-700 dark:text-amber-400">
														Paid
													</span>
												)}
												{isCurrent ? (
													<Check
														className="h-3.5 w-3.5 shrink-0"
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
									})
								)}
							</section>
						);
					})
				)}
			</PopoverContent>
		</Popover>
	);
}
