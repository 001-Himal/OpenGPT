"use client";

import { Switch } from "@/components/ui/switch";
import { applyTheme, type ThemePreference } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { useSettingsStore } from "@/stores/settings-store";
import { useUiStore } from "@/stores/ui-store";

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
	{ value: "system", label: "System" },
	{ value: "light", label: "Light" },
	{ value: "dark", label: "Dark" },
	{ value: "oled", label: "OLED" },
];

export function GeneralTab() {
	const settings = useSettingsStore((s) => s.settings);
	const save = useSettingsStore((s) => s.save);
	const setSettingsTab = useUiStore((s) => s.setSettingsTab);

	const theme = settings?.theme ?? "system";

	function handleThemeChange(next: ThemePreference): void {
		applyTheme(next);
		void save({ theme: next });
	}

	const defaultModelLabel = settings?.defaultModelId
		? settings.defaultProviderId
			? `${settings.defaultProviderId} / ${settings.defaultModelId}`
			: settings.defaultModelId
		: "None selected";

	return (
		<div className="divide-y divide-border/70">
			<div className="flex flex-wrap items-center justify-between gap-4 pb-5">
				<div>
					<p className="text-sm font-medium text-foreground">Appearance</p>
					<p className="text-xs text-muted-foreground">
						Choose your interface theme.
					</p>
				</div>
				<div className="inline-flex rounded-xl border border-border bg-muted/30 p-0.5">
					{THEME_OPTIONS.map((option) => (
						<button
							key={option.value}
							type="button"
							disabled={!settings}
							onClick={() => handleThemeChange(option.value)}
							className={cn(
								"rounded-lg px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-40",
								theme === option.value
									? "bg-background text-foreground shadow-xs"
									: "text-muted-foreground hover:text-foreground",
							)}
						>
							{option.label}
						</button>
					))}
				</div>
			</div>

			<div className="flex items-center justify-between gap-4 py-5">
				<div>
					<p className="text-sm font-medium text-foreground" id="enter-to-send-label">
						Enter to send
					</p>
					<p className="text-xs text-muted-foreground">
						When off, Enter inserts a new line instead of sending.
					</p>
				</div>
				<Switch
					aria-labelledby="enter-to-send-label"
					checked={settings?.enterToSend ?? true}
					disabled={!settings}
					onCheckedChange={(checked) => void save({ enterToSend: checked })}
				/>
			</div>

			<div className="flex items-center justify-between gap-4 py-5">
				<div>
					<p className="text-sm font-medium text-foreground" id="paid-models-label">
						Allow paid models
					</p>
					<p className="text-xs text-muted-foreground">
						Off by default so OpenGPT stays strictly $0 on free tiers.
					</p>
				</div>
				<Switch
					aria-labelledby="paid-models-label"
					checked={settings?.paidModelsEnabled ?? false}
					disabled={!settings}
					onCheckedChange={(checked) => void save({ paidModelsEnabled: checked })}
				/>
			</div>

			<div className="flex flex-wrap items-center justify-between gap-4 py-5">
				<div className="min-w-0">
					<p className="text-sm font-medium text-foreground">Default model</p>
					<p className="truncate font-mono text-xs text-muted-foreground">
						{defaultModelLabel}
					</p>
				</div>
				<button
					type="button"
					onClick={() => setSettingsTab("providers")}
					className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-[var(--sidebar-hover)]"
				>
					Providers →
				</button>
			</div>

			<div className="flex flex-wrap items-center justify-between gap-4 pt-5">
				<div>
					<p className="text-sm font-medium text-foreground">
						Custom instructions &amp; behavior toggles
					</p>
					<p className="text-xs text-muted-foreground">
						Persona, length, UI blocks, diagrams, maps, web images, and memory settings.
					</p>
				</div>
				<button
					type="button"
					onClick={() => setSettingsTab("personalization")}
					className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-[var(--sidebar-hover)]"
				>
					Personalization →
				</button>
			</div>
		</div>
	);
}
