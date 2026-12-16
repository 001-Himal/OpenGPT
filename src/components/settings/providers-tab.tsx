import { useEffect, useState } from "react";
import { CheckCircle2, RefreshCw, Terminal } from "lucide-react";

import { getDesktopApi, type OpencodeStatusInfo, type ProviderInfo } from "@/lib/desktop";
import { useChatStore } from "@/stores/chat-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useUiStore } from "@/stores/ui-store";

const PROVIDER_HINTS: Record<
	string,
	{ hint: string; placeholder: string; defaultModelId: string }
> = {
	openrouter: {
		hint: "Free :free models only ($0) auto-loaded from openrouter.ai",
		placeholder: "Paste OpenRouter key (sk-or-v1-…)",
		defaultModelId: "openrouter/free",
	},
	groq: {
		hint: "Fast free-tier inference (console.groq.com)",
		placeholder: "Paste Groq key (gsk_…)",
		defaultModelId: "llama-3.3-70b-versatile",
	},
	gemini: {
		hint: "Google AI Studio free tier (aistudio.google.com)",
		placeholder: "Paste Gemini API key (AIza…)",
		defaultModelId: "gemini-2.5-flash",
	},
	nvidia: {
		hint: "NVIDIA NIM free credits (build.nvidia.com)",
		placeholder: "Paste NVIDIA key (nvapi-…)",
		defaultModelId: "deepseek-ai/deepseek-r1",
	},
	deepseek: {
		hint: "Direct DeepSeek API (pay-per-token)",
		placeholder: "Paste DeepSeek key (sk-…)",
		defaultModelId: "deepseek-chat",
	},
};

const inputClass =
	"w-full rounded-xl border border-border bg-background px-3 py-2 text-sm";
const labelClass = "block text-sm font-medium";
const hintClass = "text-xs text-muted-foreground";
const saveButtonClass =
	"rounded-xl bg-foreground px-3 py-1.5 text-xs font-medium text-background hover:opacity-90";
const clearButtonClass =
	"rounded-xl border border-border px-3 py-1.5 text-xs text-muted-foreground hover:bg-muted";

export interface ProvidersTabProps {
	providers: ProviderInfo[] | null;
	loadFailed: boolean;
	onKeysChanged?: () => void;
}

export function ProvidersTab({
	providers,
	loadFailed,
	onKeysChanged,
}: ProvidersTabProps) {
	const [drafts, setDrafts] = useState<Record<string, string>>({});
	const [configuredKeys, setConfiguredKeys] = useState<string[]>([]);
	const [note, setNote] = useState<string | null>(null);
	const [customName, setCustomName] = useState("");
	const [customBaseUrl, setCustomBaseUrl] = useState("");
	const [customApiKey, setCustomApiKey] = useState("");
	const [customModelId, setCustomModelId] = useState("");
	const [customDisplayName, setCustomDisplayName] = useState("");
	const [customSaved, setCustomSaved] = useState(false);

	const [ocStatus, setOcStatus] = useState<OpencodeStatusInfo | null>(null);
	const [ocBusy, setOcBusy] = useState(false);

	const fetchOcStatus = async (refresh = false) => {
		try {
			const status = await getDesktopApi().getOpencodeStatus(refresh);
			setOcStatus(status);
		} catch {
			// ignore
		}
	};

	const handleReconnectOpencode = async () => {
		setOcBusy(true);
		try {
			const status = await getDesktopApi().launchOpencode();
			setOcStatus(status);
			onKeysChanged?.();
		} finally {
			setOcBusy(false);
		}
	};

	useEffect(() => {
		void fetchOcStatus();
		void getDesktopApi()
			.getProviderKeyState()
			.then((state) => {
				setConfiguredKeys(state.configuredKeys);
				if (state.custom) {
					setCustomName(state.custom.name ?? "");
					setCustomBaseUrl(state.custom.baseUrl);
					setCustomModelId(state.custom.modelId);
					setCustomDisplayName(state.custom.displayName ?? "");
					setCustomSaved(true);
				}
			})
			.catch(() => undefined);
	}, []);

	async function handleSaveKey(provider: ProviderInfo): Promise<void> {
		const rawKey = (drafts[provider.id] ?? "").trim();
		const res = await getDesktopApi().setProviderKey(provider.id, rawKey);
		setConfiguredKeys(res.configuredKeys);

		const recommended = PROVIDER_HINTS[provider.id]?.defaultModelId;
		if (rawKey && recommended && provider.id !== "deepseek") {
			void useSettingsStore.getState().save({
				defaultProviderId: provider.id,
				defaultModelId: recommended,
			});
			const activeId = useUiStore.getState().activeConversationId;
			if (activeId) {
				void useChatStore
					.getState()
					.setConversationModel(activeId, provider.id, recommended);
			}
			setNote(
				`${provider.name} key saved & active model switched to ${recommended} (Free).`,
			);
		} else {
			setNote(`${provider.name} key saved locally in app config.`);
		}
		onKeysChanged?.();
	}

	async function handleClearKey(provider: ProviderInfo): Promise<void> {
		const res = await getDesktopApi().setProviderKey(provider.id, "");
		setConfiguredKeys(res.configuredKeys);
		setDrafts((prev) => {
			const next = { ...prev };
			delete next[provider.id];
			return next;
		});
		setNote(`${provider.name} key removed.`);
		onKeysChanged?.();
	}

	async function handleSaveCustom(): Promise<void> {
		const baseUrl = customBaseUrl.trim();
		const modelId = customModelId.trim();
		if (!baseUrl || !modelId) {
			setNote("Custom provider needs both a base URL and a model ID.");
			return;
		}
		try {
			const url = new URL(baseUrl);
			if (url.protocol !== "http:" && url.protocol !== "https:") {
				throw new Error("bad protocol");
			}
		} catch {
			setNote("Custom provider base URL must be a valid http(s) URL.");
			return;
		}
		await getDesktopApi().setCustomProvider({
			baseUrl,
			modelId,
			...(customName.trim() ? { name: customName.trim() } : {}),
			...(customDisplayName.trim()
				? { displayName: customDisplayName.trim() }
				: {}),
			...(customApiKey.trim() ? { apiKey: customApiKey.trim() } : {}),
		});
		setCustomSaved(true);
		setNote("Custom endpoint saved locally.");
		onKeysChanged?.();
	}

	async function handleClearCustom(): Promise<void> {
		await getDesktopApi().setCustomProvider(null);
		setCustomName("");
		setCustomBaseUrl("");
		setCustomApiKey("");
		setCustomModelId("");
		setCustomDisplayName("");
		setCustomSaved(false);
		setNote("Custom endpoint removed.");
		onKeysChanged?.();
	}

	const builtinProviders = (providers ?? []).filter(
		(p) => p.id !== "custom" && p.id !== "opencode",
	);

	return (
		<div className="space-y-4">
			<div className="space-y-3 rounded-2xl border border-border bg-muted/20 p-4">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div className="flex items-center gap-2">
						<Terminal className="size-4 text-blue-400" />
						<span className="text-sm font-semibold">
							OpenCode Local Router
						</span>
						{ocStatus?.connected ? (
							<span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-400">
								<CheckCircle2 className="size-3" />
								Connected{ocStatus.version ? ` v${ocStatus.version}` : ""}
							</span>
						) : (
							<span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
								{ocStatus ? "Disconnected" : "Checking…"}
							</span>
						)}
					</div>
					<div className="flex items-center gap-1.5">
						<button
							type="button"
							disabled={ocBusy}
							onClick={async () => {
								setOcBusy(true);
								await fetchOcStatus(true);
								onKeysChanged?.();
								setOcBusy(false);
							}}
							className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50"
						>
							<RefreshCw className={`size-3 ${ocBusy ? "animate-spin" : ""}`} />
							Refresh
						</button>
						<button
							type="button"
							disabled={ocBusy}
							onClick={() => void handleReconnectOpencode()}
							className={saveButtonClass}
						>
							{ocStatus?.connected ? "Reconnect" : "Launch OpenCode"}
						</button>
					</div>
				</div>

				<p className={hintClass}>
					Auto-discovers all APIs, OpenCode Zen free models, and local Ollama
					models configured in your OpenCode installation.
					{ocStatus?.serviceUrl ? ` Service: ${ocStatus.serviceUrl}` : ""}
					{ocStatus ? ` · ${ocStatus.modelCount} models discovered.` : ""}
				</p>

				{ocStatus?.providers && ocStatus.providers.length > 0 ? (
					<div className="flex flex-wrap gap-1.5">
						{ocStatus.providers.map((p) => (
							<span
								key={p.id}
								className="rounded-full border border-border bg-background px-2.5 py-0.5 text-[11px] text-foreground"
							>
								{p.name}
							</span>
						))}
					</div>
				) : null}
			</div>

			<p className={hintClass}>
				Optional direct provider keys (stored locally in your Windows app data
				folder, never exposed to the UI):
			</p>

			{note ? (
				<p role="status" className="text-sm text-foreground">
					{note}
				</p>
			) : null}

			{loadFailed ? (
				<p role="alert" className="text-sm text-foreground">
					Could not load provider status.
				</p>
			) : null}

			{!loadFailed && providers === null ? (
				<p className={hintClass}>Loading providers…</p>
			) : (
				<ul className="space-y-3">
					{builtinProviders.map((provider) => {
						const draft = drafts[provider.id] ?? "";
						const configured =
							provider.configured || configuredKeys.includes(provider.id);
						return (
							<li
								key={provider.id}
								className="space-y-2 rounded-2xl border border-border p-4"
							>
								<div className="flex flex-wrap items-center gap-2">
									<span className="text-sm font-medium">{provider.name}</span>
									<span
										className={
											configured
												? "rounded-full bg-green-500/15 px-2 py-0.5 text-[11px] font-semibold text-green-600 dark:text-green-400"
												: "rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground"
										}
									>
										{configured ? "Configured" : "Not configured"}
									</span>
								</div>
								<div className="space-y-2">
									{PROVIDER_HINTS[provider.id] ? (
										<p className={hintClass}>{PROVIDER_HINTS[provider.id]!.hint}</p>
									) : null}
									<label htmlFor={`key-${provider.id}`} className={labelClass}>
										{provider.name} API key
									</label>
									<input
										id={`key-${provider.id}`}
										type="password"
										autoComplete="off"
										placeholder={
											PROVIDER_HINTS[provider.id]?.placeholder ?? "Paste API key…"
										}
										value={draft}
										onChange={(e) =>
											setDrafts((prev) => ({
												...prev,
												[provider.id]: e.target.value,
											}))
										}
										className={inputClass}
									/>
									<div className="flex flex-wrap gap-2">
										<button
											type="button"
											className={saveButtonClass}
											onClick={() => void handleSaveKey(provider)}
										>
											Save key
										</button>
										{configured && PROVIDER_HINTS[provider.id] ? (
											<button
												type="button"
												className={clearButtonClass}
												onClick={() => {
													const modelId = PROVIDER_HINTS[provider.id]!.defaultModelId;
													void useSettingsStore.getState().save({
														defaultProviderId: provider.id,
														defaultModelId: modelId,
													});
													const activeId = useUiStore.getState().activeConversationId;
													if (activeId) {
														void useChatStore
															.getState()
															.setConversationModel(activeId, provider.id, modelId);
													}
													setNote(`Switched active model to ${modelId}.`);
												}}
											>
												Use as default
											</button>
										) : null}
										<button
											type="button"
											className={clearButtonClass}
											onClick={() => void handleClearKey(provider)}
										>
											Clear
										</button>
									</div>
								</div>
							</li>
						);
					})}
				</ul>
			)}

			<div className="space-y-3 rounded-2xl border border-border p-4">
				<div className="flex flex-wrap items-center gap-2">
					<span className="text-sm font-medium">Custom endpoint</span>
					<span className="text-xs text-muted-foreground">
						Direct Ollama, LM Studio, or OpenAI-compatible URL
					</span>
					{customSaved ? (
						<span className="rounded-full bg-green-500/15 px-2 py-0.5 text-[11px] font-semibold text-green-600 dark:text-green-400">
							Configured
						</span>
					) : null}
				</div>
				<div className="grid gap-3 sm:grid-cols-2">
					<div className="space-y-1">
						<label htmlFor="custom-name" className={labelClass}>
							Name (optional)
						</label>
						<input
							id="custom-name"
							type="text"
							placeholder="Ollama / LM Studio"
							value={customName}
							onChange={(e) => setCustomName(e.target.value)}
							className={inputClass}
						/>
					</div>
					<div className="space-y-1">
						<label htmlFor="custom-model-display" className={labelClass}>
							Model label (optional)
						</label>
						<input
							id="custom-model-display"
							type="text"
							placeholder="Llama 3.3 70B"
							value={customDisplayName}
							onChange={(e) => setCustomDisplayName(e.target.value)}
							className={inputClass}
						/>
					</div>
					<div className="space-y-1 sm:col-span-2">
						<label htmlFor="custom-base-url" className={labelClass}>
							Base URL
						</label>
						<input
							id="custom-base-url"
							type="url"
							placeholder="http://localhost:11434/v1"
							value={customBaseUrl}
							onChange={(e) => setCustomBaseUrl(e.target.value)}
							className={inputClass}
						/>
					</div>
					<div className="space-y-1">
						<label htmlFor="custom-model-id" className={labelClass}>
							Model ID
						</label>
						<input
							id="custom-model-id"
							type="text"
							placeholder="llama3.3"
							value={customModelId}
							onChange={(e) => setCustomModelId(e.target.value)}
							className={inputClass}
						/>
					</div>
					<div className="space-y-1">
						<label htmlFor="custom-api-key" className={labelClass}>
							API key (optional)
						</label>
						<input
							id="custom-api-key"
							type="password"
							autoComplete="off"
							placeholder="Leave blank for local servers"
							value={customApiKey}
							onChange={(e) => setCustomApiKey(e.target.value)}
							className={inputClass}
						/>
					</div>
				</div>
				<div className="flex gap-2">
					<button
						type="button"
						className={saveButtonClass}
						onClick={() => void handleSaveCustom()}
					>
						Save custom endpoint
					</button>
					<button
						type="button"
						className={clearButtonClass}
						onClick={() => void handleClearCustom()}
					>
						Clear
					</button>
				</div>
			</div>
		</div>
	);
}
