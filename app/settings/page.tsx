"use client";

import { useEffect, useState } from "react";

import { AuthGuard } from "@/components/auth-guard";
import { ProvidersTab } from "@/components/settings/providers-tab";
import { GeneralTab } from "@/components/settings/general-tab";
import { DataTab } from "@/components/settings/data-tab";
import { PrivacyTab } from "@/components/settings/privacy-tab";
import { AppShell } from "@/components/sidebar/app-shell";
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@/components/ui/tabs";
import { fetchModels, type ProviderInfo } from "@/lib/models-client";
import { applyTheme } from "@/lib/theme";
import { useAuthStore } from "@/stores/auth-store";
import { useSettingsStore } from "@/stores/settings-store";

/**
 * Settings (Task 10): Providers (status only — keys are server env,
 * never entered here) / General / Data (export/import/wipe) / Privacy
 * ($0 disclosures). Privacy is the landing tab. On mount the settings
 * store loads (via sync) and the provider list is fetched; the theme
 * class re-syncs whenever the persisted settings theme changes.
 */
function SettingsContent() {
	const userId = useAuthStore((s) => s.user?.id);
	const loadSettings = useSettingsStore((s) => s.load);
	const theme = useSettingsStore((s) => s.settings?.theme);
	const [providers, setProviders] = useState<ProviderInfo[] | null>(null);
	const [providersFailed, setProvidersFailed] = useState(false);

	useEffect(() => {
		if (userId) void loadSettings(userId);
	}, [userId, loadSettings]);

	useEffect(() => {
		let cancelled = false;
		fetchModels()
			.then((result) => {
				if (!cancelled) setProviders(result.providers);
			})
			.catch(() => {
				if (!cancelled) setProvidersFailed(true);
			});
		return () => {
			cancelled = true;
		};
	}, []);

	useEffect(() => {
		if (theme) applyTheme(theme);
	}, [theme]);

	return (
		<main className="min-h-0 flex-1 overflow-y-auto px-4 py-6">
			<div className="mx-auto w-full max-w-3xl">
				<h1 className="text-2xl font-bold tracking-tight">Settings</h1>
				<Tabs defaultValue="privacy" className="mt-4">
					<TabsList aria-label="Settings sections">
						<TabsTrigger value="providers">Providers</TabsTrigger>
						<TabsTrigger value="general">General</TabsTrigger>
						<TabsTrigger value="data">Data</TabsTrigger>
						<TabsTrigger value="privacy">Privacy</TabsTrigger>
					</TabsList>
					<TabsContent value="providers">
						<ProvidersTab providers={providers} loadFailed={providersFailed} />
					</TabsContent>
					<TabsContent value="general">
						<GeneralTab />
					</TabsContent>
					<TabsContent value="data">
						<DataTab />
					</TabsContent>
					<TabsContent value="privacy">
						<PrivacyTab />
					</TabsContent>
				</Tabs>
			</div>
		</main>
	);
}

export default function SettingsPage() {
	return (
		<AuthGuard>
			<AppShell>
				<SettingsContent />
			</AppShell>
		</AuthGuard>
	);
}
