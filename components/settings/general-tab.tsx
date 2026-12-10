"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { applyTheme, type ThemePreference } from "@/lib/theme";
import { useSettingsStore } from "@/stores/settings-store";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
	{ value: "system", label: "System" },
	{ value: "light", label: "Light" },
	{ value: "dark", label: "Dark" },
];

/**
 * General tab (Task 10): theme (applied immediately + persisted),
 * enter-to-send, custom instructions, default model readout, and the
 * paid-models opt-in. All writes go through settingsStore.save
 * (cache-first + sync), so they work offline via the outbox.
 */
export function GeneralTab() {
	const settings = useSettingsStore((s) => s.settings);
	const save = useSettingsStore((s) => s.save);
	const [instructions, setInstructions] = useState("");
	const [savingInstructions, setSavingInstructions] = useState(false);

	const theme = settings?.theme ?? "system";

	useEffect(() => {
		setInstructions(settings?.customInstructions ?? "");
	}, [settings?.customInstructions]);

	function handleThemeChange(next: ThemePreference): void {
		// Apply immediately (no flash waiting on sync), then persist.
		applyTheme(next);
		void save({ theme: next });
	}

	async function handleSaveInstructions(): Promise<void> {
		setSavingInstructions(true);
		try {
			await save({
				customInstructions: instructions === "" ? null : instructions,
			});
		} finally {
			setSavingInstructions(false);
		}
	}

	const defaultModelLabel = settings?.defaultModelId
		? settings.defaultProviderId
			? `${settings.defaultProviderId} / ${settings.defaultModelId}`
			: settings.defaultModelId
		: "No default model selected";

	return (
		<div className="space-y-6">
			<fieldset>
				<legend className="text-sm font-medium">Theme</legend>
				<div className="mt-2 flex flex-wrap gap-4">
					{THEME_OPTIONS.map((option) => (
						<label
							key={option.value}
							className="inline-flex cursor-pointer items-center gap-2 text-sm"
						>
							<input
								type="radio"
								name="theme"
								value={option.value}
								checked={theme === option.value}
								disabled={!settings}
								onChange={() => handleThemeChange(option.value)}
								className="size-4 accent-foreground"
							/>
							{option.label}
						</label>
					))}
				</div>
			</fieldset>

			<div className="flex items-center justify-between gap-4">
				<div>
					<p className="text-sm font-medium" id="enter-to-send-label">
						Enter to send
					</p>
					<p className="text-sm text-muted-foreground">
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

			<div>
				<label
					htmlFor="custom-instructions"
					className="text-sm font-medium"
				>
					Custom instructions
				</label>
				<textarea
					id="custom-instructions"
					value={instructions}
					onChange={(event) => setInstructions(event.target.value)}
					maxLength={8000}
					rows={4}
					placeholder="Instructions added to every chat (optional)"
					className="mt-2 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30"
				/>
				<div className="mt-2 flex items-center justify-between gap-2">
					<p className="text-xs text-muted-foreground">
						{instructions.length}/8000
					</p>
					<Button
						type="button"
						size="sm"
						disabled={!settings || savingInstructions}
						onClick={() => void handleSaveInstructions()}
					>
						Save instructions
					</Button>
				</div>
			</div>

			<div className="flex flex-wrap items-center justify-between gap-2">
				<div>
					<p className="text-sm font-medium">Default model</p>
					<p className="text-sm text-muted-foreground">
						{defaultModelLabel}
					</p>
				</div>
				<Link
					href="/"
					className="text-sm font-medium text-foreground underline-offset-4 hover:underline"
				>
					Change on home screen
				</Link>
			</div>

			<div className="flex items-start justify-between gap-4">
				<div>
					<p className="text-sm font-medium" id="paid-models-label">
						Paid models
					</p>
					<p className="mt-1 text-sm text-muted-foreground">
						Off by default. Warning: if you turn this on and a provider
						key or balance is configured on the server, charges may
						apply — HIMAL AI never enables paid models automatically.
					</p>
				</div>
				<Switch
					aria-labelledby="paid-models-label"
					checked={settings?.paidModelsEnabled ?? false}
					disabled={!settings}
					onCheckedChange={(checked) =>
						void save({ paidModelsEnabled: checked })
					}
				/>
			</div>
		</div>
	);
}
