"use client";

import { useEffect, useState } from "react";
import {
	Database,
	KeyRound,
	Plus,
	Settings,
	Shield,
	Sparkles,
	Trash2,
	Volume2,
	X,
} from "lucide-react";

import { DataTab } from "@/components/settings/data-tab";
import { GeneralTab } from "@/components/settings/general-tab";
import { PrivacyTab } from "@/components/settings/privacy-tab";
import { ProvidersTab } from "@/components/settings/providers-tab";
import { useTts } from "@/hooks/use-speech";
import {
	ASSISTANT_TOGGLE_GROUPS,
	ASSISTANT_TOGGLE_ITEMS,
	DEFAULT_ASSISTANT_PREFS,
	normalizeAssistantPrefs,
	PERSONA_OPTIONS,
	VERBOSITY_OPTIONS,
	type AssistantPrefs,
} from "@/lib/assistant-prefs";
import {
	getDesktopApi,
	type SpeechStatusInfo,
	type SpeechVoiceInfo,
} from "@/lib/desktop";
import { fetchModels, type ProviderInfo } from "@/lib/models-client";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/stores/chat-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useUiStore, type SettingsTabKey } from "@/stores/ui-store";

const NAV_ITEMS: { id: SettingsTabKey; label: string; icon: typeof Settings }[] =
	[
		{ id: "general", label: "General", icon: Settings },
		{ id: "personalization", label: "Personalization", icon: Sparkles },
		{ id: "speech", label: "Speech", icon: Volume2 },
		{ id: "providers", label: "Providers & Keys", icon: KeyRound },
		{ id: "data", label: "Data controls", icon: Database },
		{ id: "privacy", label: "Privacy", icon: Shield },
	];

function PersonalizationSection() {
	const settings = useSettingsStore((s) => s.settings);
	const save = useSettingsStore((s) => s.save);
	const memories = useChatStore((s) => s.memories);
	const loadMemories = useChatStore((s) => s.loadMemories);
	const addMemory = useChatStore((s) => s.addMemory);
	const deleteMemory = useChatStore((s) => s.deleteMemory);

	const [instructions, setInstructions] = useState(
		settings?.customInstructions ?? "",
	);
	const [subject, setSubject] = useState("");
	const [content, setContent] = useState("");
	const [savedNote, setSavedNote] = useState(false);
	const [showPromptPreview, setShowPromptPreview] = useState(false);

	const prefs = normalizeAssistantPrefs(settings?.assistantPrefs);

	const updatePref = async <K extends keyof AssistantPrefs>(
		key: K,
		value: AssistantPrefs[K],
	) => {
		await save({
			assistantPrefs: {
				...prefs,
				[key]: value,
			},
		});
	};

	useEffect(() => {
		void loadMemories();
	}, [loadMemories]);

	useEffect(() => {
		setInstructions(settings?.customInstructions ?? "");
	}, [settings?.customInstructions]);

	const activeCapabilitiesPreview = [
		`Persona: ${prefs.personaStyle} | Verbosity: ${prefs.responseVerbosity}`,
		`Auto-intent: ${prefs.autoIntentEnabled ? "ON" : "OFF"} | Teaching pipeline: ${prefs.teachingModeHelpers ? "ON" : "OFF"} | Challenge assumptions: ${prefs.criticalThinkingEnabled ? "ON" : "OFF"}`,
		`Rich UI (Bento/OpenUI/Charts): ${prefs.richUiEnabled ? "ON" : "OFF"} | Pastel lists: ${prefs.pastelColorsEnabled ? "ON" : "OFF"} | Quizzes/Checklists: ${prefs.interactiveStudyEnabled ? "ON" : "OFF"}`,
		`Mermaid diagrams: ${prefs.diagramsEnabled ? "ON" : "OFF"} | Maps: ${prefs.mapsEnabled ? "ON" : "OFF"} | Web reference images: ${prefs.imageSearchEnabled ? "ON" : "OFF"}`,
		`Web search: ${prefs.webSearchEnabled ? "ON" : "OFF"} | Calculator/JS sandbox: ${prefs.codeToolsEnabled ? "ON" : "OFF"} | Memory recall: ${prefs.memoryEnabled ? "ON" : "OFF"} | Brain Dreaming: ${prefs.brainDreamingEnabled ? "ON" : "OFF"}`,
	].join("\n");

	return (
		<div className="space-y-6">
			<div>
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div>
						<h3 className="text-sm font-semibold text-foreground">
							Custom instructions
						</h3>
						<p className="mt-1 text-xs text-muted-foreground">
							What should OpenGPT know about you and how should it adapt?
						</p>
					</div>
					<button
						type="button"
						onClick={() => setShowPromptPreview((v) => !v)}
						className="rounded-lg border border-border px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-[var(--sidebar-hover)] hover:text-foreground"
					>
						{showPromptPreview ? "Hide active profile" : "Preview active profile"}
					</button>
				</div>
				<textarea
					value={instructions}
					onChange={(e) => setInstructions(e.target.value)}
					rows={4}
					maxLength={8000}
					placeholder="e.g., Be concise, teach DSA using C++, prefer practical diagrams and MCQs, skip fluff…"
					className="mt-2 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-foreground/20"
				/>
				<div className="mt-2 flex items-center justify-between">
					<span className="text-xs text-muted-foreground">
						{savedNote ? "Saved" : `${instructions.length}/8000`}
					</span>
					<button
						type="button"
						disabled={!settings}
						onClick={async () => {
							await save({
								customInstructions:
									instructions.trim() === "" ? null : instructions,
							});
							setSavedNote(true);
							window.setTimeout(() => setSavedNote(false), 1500);
						}}
						className="rounded-lg bg-foreground px-3 py-1.5 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-40"
					>
						Save instructions
					</button>
				</div>
				{showPromptPreview ? (
					<pre className="mt-3 max-w-full whitespace-pre-wrap break-words rounded-xl border border-border/70 bg-muted/40 p-3 font-mono text-[11px] leading-relaxed text-muted-foreground">
						{activeCapabilitiesPreview}
						{instructions.trim() ? `\n\nCustom Instructions:\n${instructions.trim()}` : ""}
					</pre>
				) : null}
			</div>

			{/* Behavior, Visual UI, Tool & Memory Toggles */}
			<div className="space-y-4 border-t border-border pt-5">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div>
						<h3 className="text-sm font-semibold text-foreground">
							Assistant behavior & UI toggles
						</h3>
						<p className="mt-0.5 text-xs text-muted-foreground">
							Fine-tune how OpenGPT plans answers, picks visuals, uses tools, and manages memory.
						</p>
					</div>
					<button
						type="button"
						disabled={!settings}
						onClick={() => void save({ assistantPrefs: { ...DEFAULT_ASSISTANT_PREFS } })}
						className="rounded-lg border border-border px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-[var(--sidebar-hover)] hover:text-foreground disabled:opacity-40"
					>
						Reset defaults
					</button>
				</div>

				<div className="grid gap-3 sm:grid-cols-2">
					<div className="space-y-1.5 rounded-xl border border-border/80 bg-muted/20 p-3">
						<span className="text-xs font-semibold text-foreground">Response length</span>
						<div className="grid grid-cols-3 gap-1">
							{VERBOSITY_OPTIONS.map((opt) => (
								<button
									key={opt.value}
									type="button"
									disabled={!settings}
									title={opt.hint}
									onClick={() => void updatePref("responseVerbosity", opt.value)}
									className={cn(
										"rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors",
										prefs.responseVerbosity === opt.value
											? "border-foreground bg-foreground text-background"
											: "border-border bg-background/60 text-muted-foreground hover:text-foreground",
									)}
								>
									{opt.label}
								</button>
							))}
						</div>
					</div>
					<div className="space-y-1.5 rounded-xl border border-border/80 bg-muted/20 p-3">
						<span className="text-xs font-semibold text-foreground">Default persona</span>
						<div className="flex flex-wrap gap-1">
							{PERSONA_OPTIONS.map((opt) => (
								<button
									key={opt.value}
									type="button"
									disabled={!settings}
									onClick={() => void updatePref("personaStyle", opt.value)}
									className={cn(
										"rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors",
										prefs.personaStyle === opt.value
											? "border-foreground bg-foreground text-background"
											: "border-border bg-background/60 text-muted-foreground hover:text-foreground",
									)}
								>
									{opt.label}
								</button>
							))}
						</div>
					</div>
				</div>

				{ASSISTANT_TOGGLE_GROUPS.map((group) => {
					const items = ASSISTANT_TOGGLE_ITEMS.filter((it) => it.group === group.id);
					return (
						<div key={group.id} className="space-y-2">
							<div>
								<h4 className="text-xs font-semibold text-foreground">{group.title}</h4>
								<p className="text-[11px] text-muted-foreground">{group.description}</p>
							</div>
							<div className="divide-y divide-border/60 rounded-xl border border-border/80 bg-muted/15">
								{items.map((item) => {
									const enabled = Boolean(prefs[item.key]);
									return (
										<div
											key={item.key}
											className="flex items-center justify-between gap-3 px-3 py-2.5"
										>
											<div className="min-w-0">
												<p className="text-xs font-medium text-foreground">
													{item.label}
												</p>
												<p className="text-[11px] leading-snug text-muted-foreground">
													{item.description}
												</p>
											</div>
											<button
												type="button"
												role="switch"
												aria-checked={enabled}
												aria-label={item.label}
												disabled={!settings}
												onClick={() => void updatePref(item.key, !enabled)}
												className={cn(
													"inline-flex h-6 w-11 shrink-0 items-center rounded-full border p-0.5 transition-colors disabled:opacity-40",
													enabled
														? "justify-end border-emerald-500/40 bg-emerald-500/80"
														: "justify-start border-border bg-muted",
												)}
											>
												<span className="size-4 rounded-full bg-white shadow-xs" />
											</button>
										</div>
									);
								})}
							</div>
						</div>
					);
				})}
			</div>

			<div className="border-t border-border pt-5">
				<h3 className="text-sm font-semibold text-foreground">Memory</h3>
				<p className="mt-1 text-xs text-muted-foreground">
					Personal facts & preferences saved locally in your workspace.
				</p>
				<div className="mt-3 flex flex-col gap-2 sm:flex-row">
					<input
						type="text"
						value={subject}
						onChange={(e) => setSubject(e.target.value)}
						placeholder="Topic (e.g. Stack)"
						className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm sm:w-36"
					/>
					<input
						type="text"
						value={content}
						onChange={(e) => setContent(e.target.value)}
						placeholder="Fact (e.g. I use Next.js + OpenCode)"
						className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-1.5 text-sm"
					/>
					<button
						type="button"
						disabled={!content.trim()}
						onClick={async () => {
							await addMemory({
								subject: subject.trim() || "Preference",
								content: content.trim(),
							});
							setSubject("");
							setContent("");
						}}
						className="inline-flex items-center justify-center gap-1 rounded-lg bg-foreground px-3 py-1.5 text-xs font-medium text-background disabled:opacity-40"
					>
						<Plus className="size-3.5" />
						Add
					</button>
				</div>

				{memories.length === 0 ? (
					<p className="mt-3 text-xs text-muted-foreground">
						No saved memories yet.
					</p>
				) : (
					<ul className="mt-3 space-y-2">
						{memories.map((mem) => (
							<li
								key={mem.id}
								className="flex items-start justify-between gap-3 rounded-xl border border-border bg-muted/40 px-3 py-2"
							>
								<div className="min-w-0">
									<p className="text-xs font-semibold text-foreground">
										{mem.subject}
									</p>
									<p className="text-xs text-muted-foreground">
										{mem.content}
									</p>
								</div>
								<button
									type="button"
									aria-label={`Delete memory ${mem.subject}`}
									onClick={() => void deleteMemory(mem.id)}
									className="shrink-0 rounded p-1 text-muted-foreground hover:text-red-400"
								>
									<Trash2 className="size-3.5" />
								</button>
							</li>
						))}
					</ul>
				)}
			</div>
		</div>
	);
}

const FALLBACK_VOICES: SpeechVoiceInfo[] = [
	{ id: "af_heart", label: "Heart (American Female)", gender: "Female", accent: "American" },
	{ id: "af_bella", label: "Bella (American Female)", gender: "Female", accent: "American" },
	{ id: "af_nova", label: "Nova (American Female)", gender: "Female", accent: "American" },
	{ id: "am_michael", label: "Michael (American Male)", gender: "Male", accent: "American" },
	{ id: "am_adam", label: "Adam (American Male)", gender: "Male", accent: "American" },
	{ id: "am_fenrir", label: "Fenrir (American Male)", gender: "Male", accent: "American" },
	{ id: "bf_emma", label: "Emma (British Female)", gender: "Female", accent: "British" },
	{ id: "bm_george", label: "George (British Male)", gender: "Male", accent: "British" },
];

function SpeechSection() {
	const speechVoiceName = useUiStore((s) => s.speechVoiceName);
	const setSpeechVoiceName = useUiStore((s) => s.setSpeechVoiceName);
	const speechSpeed = useUiStore((s) => s.speechSpeed);
	const setSpeechSpeed = useUiStore((s) => s.setSpeechSpeed);
	const { speak, stop, speakingMessageId } = useTts();
	const [status, setStatus] = useState<SpeechStatusInfo | null>(null);
	const [loadingStatus, setLoadingStatus] = useState(true);

	useEffect(() => {
		let cancelled = false;
		setLoadingStatus(true);
		getDesktopApi()
			.getSpeechStatus()
			.then((res) => {
				if (!cancelled) setStatus(res);
			})
			.catch(() => undefined)
			.finally(() => {
				if (!cancelled) setLoadingStatus(false);
			});
		return () => {
			cancelled = true;
		};
	}, []);

	const voices =
		status?.voices && status.voices.length > 0 ? status.voices : FALLBACK_VOICES;

	const groups = [
		{
			label: "American Female",
			items: voices.filter((v) => v.accent === "American" && v.gender === "Female"),
		},
		{
			label: "American Male",
			items: voices.filter((v) => v.accent === "American" && v.gender === "Male"),
		},
		{
			label: "British Female",
			items: voices.filter((v) => v.accent === "British" && v.gender === "Female"),
		},
		{
			label: "British Male",
			items: voices.filter((v) => v.accent === "British" && v.gender === "Male"),
		},
		{
			label: "Other Voices",
			items: voices.filter(
				(v) => v.accent !== "American" && v.accent !== "British",
			),
		},
	].filter((g) => g.items.length > 0);

	const previewId = "__voice_preview__";
	const isPreviewing = speakingMessageId === previewId;

	const togglePreview = () => {
		if (isPreviewing) {
			stop();
			return;
		}
		speak(
			previewId,
			"Hello! This is OpenGPT speaking with your selected natural local voice.",
		);
	};

	return (
		<div className="space-y-6">
			<div className="grid gap-3 sm:grid-cols-2">
				<div className="rounded-xl border border-border bg-muted/30 p-3.5">
					<div className="flex items-center justify-between gap-2">
						<span className="text-xs font-semibold text-foreground">
							Voice Transcription (Whisper)
						</span>
						<span
							className={cn(
								"rounded-full px-2 py-0.5 text-[10px] font-medium",
								loadingStatus
									? "bg-muted text-muted-foreground"
									: status?.whisper.available
										? "bg-emerald-500/15 text-emerald-400"
										: "bg-amber-500/15 text-amber-400",
							)}
						>
							{loadingStatus
								? "Checking…"
								: status?.whisper.available
									? "Handy Ready"
									: "Not found"}
						</span>
					</div>
					<p className="mt-1.5 truncate text-[11px] text-muted-foreground">
						{status?.whisper.modelName
							? `Model: ${status.whisper.modelName}`
							: status?.whisper.error || "Click the microphone in chat to record and transcribe locally."}
					</p>
				</div>

				<div className="rounded-xl border border-border bg-muted/30 p-3.5">
					<div className="flex items-center justify-between gap-2">
						<span className="text-xs font-semibold text-foreground">
							Read Aloud (Kokoro-82M)
						</span>
						<span
							className={cn(
								"rounded-full px-2 py-0.5 text-[10px] font-medium",
								loadingStatus
									? "bg-muted text-muted-foreground"
									: status?.tts.available
										? "bg-emerald-500/15 text-emerald-400"
										: "bg-amber-500/15 text-amber-400",
							)}
						>
							{loadingStatus
								? "Checking…"
								: status?.tts.available
									? "Local Neural TTS"
									: "System Fallback"}
						</span>
					</div>
					<p className="mt-1.5 text-[11px] text-muted-foreground">
						{status?.tts.available
							? `${voices.length} natural male & female voices loaded locally.`
							: status?.tts.error || "Using system voice fallback."}
					</p>
				</div>
			</div>

			<div className="space-y-3">
				<div>
					<h3 className="text-sm font-semibold text-foreground">
						Read aloud voice
					</h3>
					<p className="mt-1 text-xs text-muted-foreground">
						Choose a natural male or female voice tone for the Read Aloud button on messages.
					</p>
				</div>

				<div className="flex flex-wrap items-center gap-2.5">
					<select
						value={speechVoiceName ?? "af_heart"}
						onChange={(e) => setSpeechVoiceName(e.target.value || "af_heart")}
						aria-label="Voice selection"
						className="min-w-60 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
					>
						{groups.map((group) => (
							<optgroup key={group.label} label={group.label}>
								{group.items.map((v) => (
									<option key={v.id} value={v.id}>
										{v.label}
									</option>
								))}
							</optgroup>
						))}
					</select>

					<select
						value={String(speechSpeed)}
						onChange={(e) => setSpeechSpeed(Number(e.target.value))}
						aria-label="Speech speed"
						className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
					>
						<option value="0.85">0.85x Slow</option>
						<option value="1">1.0x Normal</option>
						<option value="1.15">1.15x Brisk</option>
						<option value="1.25">1.25x Fast</option>
					</select>

					<button
						type="button"
						onClick={togglePreview}
						className="rounded-lg border border-border px-3.5 py-2 text-xs font-medium text-foreground hover:bg-[var(--sidebar-hover)]"
					>
						{isPreviewing ? "Stop preview" : "Test voice"}
					</button>
				</div>
			</div>
		</div>
	);
}

/**
 * ChatGPT-style centered Settings modal with left section navigation.
 */
export function SettingsModal() {
	const open = useUiStore((s) => s.settingsOpen);
	const setOpen = useUiStore((s) => s.setSettingsOpen);
	const tab = useUiStore((s) => s.settingsTab);
	const setTab = useUiStore((s) => s.setSettingsTab);

	const [providers, setProviders] = useState<ProviderInfo[] | null>(null);
	const [loadFailed, setLoadFailed] = useState(false);

	const reloadProviders = () => {
		fetchModels()
			.then((res) => {
				setProviders(res.providers);
				setLoadFailed(false);
			})
			.catch(() => setLoadFailed(true));
	};

	useEffect(() => {
		if (!open) return;
		reloadProviders();
	}, [open]);

	if (!open) return null;

	return (
		<div
			role="dialog"
			aria-modal="true"
			aria-label="Settings"
			className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-[2px] sm:p-6"
			onClick={() => setOpen(false)}
		>
			<div
				className="flex h-[82vh] max-h-[680px] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[var(--popover-border)] bg-[var(--surface-popover)] shadow-2xl md:flex-row"
				onClick={(e) => e.stopPropagation()}
			>
				<div className="flex shrink-0 flex-row items-center justify-between gap-2 border-b border-border px-3 py-2.5 md:w-52 md:flex-col md:items-stretch md:justify-start md:border-b-0 md:border-r md:p-3">
					<div className="flex items-center justify-between md:mb-2 md:px-2">
						<h2 className="text-base font-semibold text-foreground">
							Settings
						</h2>
						<button
							type="button"
							aria-label="Close settings"
							onClick={() => setOpen(false)}
							className="inline-flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-[var(--sidebar-hover)] hover:text-foreground md:hidden"
						>
							<X className="size-4" />
						</button>
					</div>
					<nav className="flex gap-1 overflow-x-auto md:flex-col">
						{NAV_ITEMS.map((item) => {
							const Icon = item.icon;
							const active = tab === item.id;
							return (
								<button
									key={item.id}
									type="button"
									onClick={() => setTab(item.id)}
									className={cn(
										"flex shrink-0 items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium transition-colors",
										active
											? "bg-[var(--sidebar-active)] text-foreground"
											: "text-muted-foreground hover:bg-[var(--sidebar-hover)] hover:text-foreground",
									)}
								>
									<Icon className="size-4 shrink-0" />
									<span>{item.label}</span>
								</button>
							);
						})}
					</nav>
				</div>

				<div className="flex min-h-0 flex-1 flex-col">
					<div className="hidden h-12 shrink-0 items-center justify-between border-b border-border px-5 md:flex">
						<h3 className="text-sm font-semibold text-foreground">
							{NAV_ITEMS.find((n) => n.id === tab)?.label}
						</h3>
						<button
							type="button"
							aria-label="Close settings"
							onClick={() => setOpen(false)}
							className="inline-flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-[var(--sidebar-hover)] hover:text-foreground"
						>
							<X className="size-4" />
						</button>
					</div>
					<div className="min-h-0 flex-1 overflow-y-auto p-5">
						{tab === "general" ? <GeneralTab /> : null}
						{tab === "personalization" ? <PersonalizationSection /> : null}
						{tab === "speech" ? <SpeechSection /> : null}
						{tab === "providers" ? (
							<ProvidersTab
								providers={providers}
								loadFailed={loadFailed}
								onKeysChanged={reloadProviders}
							/>
						) : null}
						{tab === "data" ? <DataTab /> : null}
						{tab === "privacy" ? <PrivacyTab /> : null}
					</div>
				</div>
			</div>
		</div>
	);
}
