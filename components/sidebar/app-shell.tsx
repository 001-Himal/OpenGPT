"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Menu, SquarePen } from "lucide-react";

import { useViewportMode } from "@/hooks/use-viewport-mode";
import { usePwaStandalone } from "@/hooks/use-pwa-standalone";
import { applyTheme } from "@/lib/theme";
import { useAuthStore } from "@/stores/auth-store";
import { useChatStore } from "@/stores/chat-store";
import { useSettingsStore } from "@/stores/settings-store";
import { Button } from "@/components/ui/button";
import { DataRecoveryBanner } from "@/components/data-recovery-banner";
import { MobileDrawer } from "@/components/mobile/mobile-drawer";
import { DesktopSidebar } from "./desktop-sidebar";

const SIDEBAR_COLLAPSED_KEY = "himal-sidebar-collapsed";

export interface AppShellProps {
	children: ReactNode;
	activeConversationId?: string;
	/** Task 9 model selector mounts here (header left on desktop, topbar on mobile). */
	modelSlot?: ReactNode;
}

/**
 * Responsive shell (Task 7 brief): ChatGPT-Web-like static sidebar ≥1024,
 * ChatGPT-app-like topbar + drawer <1024. On mount with a user present,
 * loads conversations + settings (cache-first stores from Task 6).
 */
export function AppShell({
	children,
	activeConversationId,
	modelSlot,
}: AppShellProps) {
	const router = useRouter();
	const mode = useViewportMode();
	const standalone = usePwaStandalone();
	const userId = useAuthStore((s) => s.user?.id);
	const theme = useSettingsStore((s) => s.settings?.theme);
	const loadConversations = useChatStore((s) => s.loadConversations);
	const createConversation = useChatStore((s) => s.createConversation);
	const loadSettings = useSettingsStore((s) => s.load);

	const [collapsed, setCollapsed] = useState(false);
	const [drawerOpen, setDrawerOpen] = useState(false);
	const [mobileNewChatError, setMobileNewChatError] = useState<string | null>(
		null,
	);

	async function handleMobileNewChat(): Promise<void> {
		setMobileNewChatError(null);
		try {
			const conversation = await createConversation();
			router.push(`/chat/${conversation.id}`);
		} catch (error) {
			// No inline space on the mobile topbar: announce via a sr-only
			// alert (the drawer's New chat button shows the same error
			// inline) and stay on the current page.
			setMobileNewChatError(
				error instanceof Error && error.message === "no_model_configured"
					? "No model configured. Add an API key in Settings."
					: "Could not start a new chat. Please try again.",
			);
		}
	}

	useEffect(() => {
		try {
			setCollapsed(
				window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1",
			);
		} catch {
			// storage unavailable — keep expanded
		}
	}, []);

	const toggleCollapsed = useCallback(() => {
		setCollapsed((prev) => {
			const next = !prev;
			try {
				window.localStorage.setItem(
					SIDEBAR_COLLAPSED_KEY,
					next ? "1" : "0",
				);
			} catch {
				// storage unavailable — state still toggles
			}
			return next;
		});
	}, []);

	const isDesktop = mode === "desktop";

	useEffect(() => {
		if (isDesktop) setDrawerOpen(false);
	}, [isDesktop]);

	useEffect(() => {
		if (!userId) return;
		void loadConversations();
		void loadSettings(userId);
	}, [userId, loadConversations, loadSettings]);

	// Reconnect flush (Issue 4): coming back online / to the foreground
	// pushes the outbox (incl. queued offline messages) and re-pulls.
	useEffect(() => {
		if (!userId) return;
		const flush = () => {
			void useChatStore.getState().syncNow();
		};
		const onVisibilityChange = () => {
			if (document.visibilityState === "visible") flush();
		};
		window.addEventListener("online", flush);
		document.addEventListener("visibilitychange", onVisibilityChange);
		return () => {
			window.removeEventListener("online", flush);
			document.removeEventListener("visibilitychange", onVisibilityChange);
		};
	}, [userId]);

	// Theme subscription (M2): apply the settings theme everywhere, not
	// only on the Settings page. The class check guards re-apply loops
	// (applyTheme is idempotent, but avoid redundant localStorage writes).
	useEffect(() => {
		if (!theme) return;
		const root = document.documentElement;
		const alreadyApplied =
			theme === "dark"
				? root.classList.contains("dark")
				: theme === "light"
					? root.classList.contains("light")
					: !root.classList.contains("dark") &&
						!root.classList.contains("light");
		if (!alreadyApplied) applyTheme(theme);
	}, [theme]);

	return (
		<div
			data-testid="app-shell"
			data-pwa-standalone={standalone ? "true" : undefined}
			className="flex h-dvh w-full overflow-hidden bg-background text-foreground"
		>
			{isDesktop ? (
				<DesktopSidebar
					collapsed={collapsed}
					onToggleCollapse={toggleCollapsed}
					activeConversationId={activeConversationId}
				/>
			) : null}

			<div className="flex min-w-0 flex-1 flex-col">
				{isDesktop ? (
					<header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border px-4">
						<div className="flex min-w-0 items-center gap-2">
							{modelSlot ?? null}
						</div>
						<div aria-hidden="true" />
					</header>
				) : (
					<header
						className="flex shrink-0 items-center gap-1 border-b border-border px-2"
						style={{ paddingTop: "env(safe-area-inset-top)" }}
					>
						<Button
							type="button"
							variant="ghost"
							size="icon"
							aria-label="Open menu"
							onClick={() => setDrawerOpen(true)}
						>
							<Menu />
						</Button>
						<div className="flex min-w-0 flex-1 items-center justify-center px-1">
							{modelSlot ?? (
								<span className="truncate text-base font-semibold">
									HIMAL AI
								</span>
							)}
						</div>
						<Button
							type="button"
							variant="ghost"
							size="icon"
							aria-label="New chat"
							title={mobileNewChatError ?? "New chat"}
							onClick={() => void handleMobileNewChat()}
						>
							<SquarePen />
						</Button>
						{mobileNewChatError ? (
							<span role="alert" className="sr-only">
								{mobileNewChatError}
							</span>
						) : null}
					</header>
				)}

				<DataRecoveryBanner />

				<div className="flex min-h-0 flex-1 flex-col overflow-hidden">
					{children}
				</div>
			</div>

			{!isDesktop ? (
				<MobileDrawer
					open={drawerOpen}
					onOpenChange={setDrawerOpen}
					activeConversationId={activeConversationId}
				/>
			) : null}
		</div>
	);
}
