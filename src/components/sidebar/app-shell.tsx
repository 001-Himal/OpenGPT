import { useCallback, useEffect, useState, type ReactNode } from "react";

import { CanvasPanel } from "@/components/chat/canvas-panel";
import { ModelRouterSettingsButton } from "@/components/chat/model-selector";
import { VoiceModeModal } from "@/components/chat/voice-mode-modal";
import {
	CanvasIcon,
	MobileMenuIcon,
	NewChatIcon,
	SidebarToggleIcon,
	TemporaryChatIcon,
} from "@/components/icons/chatgpt-icons";
import { MobileDrawer } from "@/components/mobile/mobile-drawer";
import { SearchModal } from "@/components/modals/search-modal";
import { SettingsModal } from "@/components/modals/settings-modal";
import { WorkspaceModals } from "@/components/modals/workspace-modals";
import { FilePreviewModal } from "@/components/ui/file-preview-modal";
import { useViewportMode } from "@/hooks/use-viewport-mode";
import { getDesktopApi } from "@/lib/desktop";
import { applyTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/stores/chat-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useUiStore } from "@/stores/ui-store";
import { DesktopSidebar } from "./desktop-sidebar";

const SIDEBAR_COLLAPSED_KEY = "himal-sidebar-collapsed";

export interface AppShellProps {
	children: ReactNode;
	activeConversationId?: string;
	modelSlot?: ReactNode;
}

export function AppShell({
	children,
	activeConversationId,
	modelSlot,
}: AppShellProps) {
	const mode = useViewportMode();
	const theme = useSettingsStore((s) => s.settings?.theme);
	const loadAll = useChatStore((s) => s.loadAll);
	const initListeners = useChatStore((s) => s.initListeners);
	const deleteConversation = useChatStore((s) => s.deleteConversation);
	const conversations = useChatStore((s) => s.conversations);
	const loadSettings = useSettingsStore((s) => s.load);

	const temporaryChat = useUiStore((s) => s.temporaryChat);
	const toggleTemporaryChat = useUiStore((s) => s.toggleTemporaryChat);
	const canvasOpen = useUiStore((s) => s.canvas.open);
	const openCanvas = useUiStore((s) => s.openCanvas);
	const closeCanvas = useUiStore((s) => s.closeCanvas);
	const setActiveView = useUiStore((s) => s.setActiveView);
	const setActiveConversationId = useUiStore((s) => s.setActiveConversationId);
	const setBrainChatRequested = useUiStore((s) => s.setBrainChatRequested);

	const [collapsed, setCollapsed] = useState(false);
	const [drawerOpen, setDrawerOpen] = useState(false);

	const handleNewChat = useCallback(() => {
		const current = activeConversationId
			? conversations.find((c) => c.id === activeConversationId)
			: undefined;
		if (current && current.messageCount === 0 && current.title === "New chat") {
			void deleteConversation(current.id);
		}
		toggleTemporaryChat(false);
		setActiveView("chat");
		setActiveConversationId(null);
		requestAnimationFrame(() => {
			document
				.querySelector<HTMLTextAreaElement>('textarea[placeholder="Message OpenGPT"]')
				?.focus();
		});
	}, [
		activeConversationId,
		conversations,
		deleteConversation,
		setActiveConversationId,
		setActiveView,
		toggleTemporaryChat,
	]);

	useEffect(() => {
		try {
			setCollapsed(
				window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1",
			);
		} catch {
			// ignore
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
				// ignore
			}
			return next;
		});
	}, []);

	const isDesktop = mode === "desktop";

	useEffect(() => {
		if (isDesktop) setDrawerOpen(false);
	}, [isDesktop]);

	useEffect(() => {
		void loadSettings();
		void loadAll();
		const unsubChat = initListeners();
		const unsubCmd = getDesktopApi().onDesktopCommand((cmd) => {
			if (cmd === "new-chat") void handleNewChat();
			if (cmd === "focus-composer") {
				const el = document.querySelector<HTMLTextAreaElement>(
					'textarea[placeholder="Message OpenGPT"]',
				);
				el?.focus();
			}
		});
		return () => {
			unsubChat();
			unsubCmd();
		};
	}, [loadSettings, loadAll, initListeners, handleNewChat]);

	useEffect(() => {
		if (!theme) return;
		applyTheme(theme);
	}, [theme]);

	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if (!e.ctrlKey && !e.metaKey) return;
			if (e.shiftKey && e.key.toLowerCase() === "m") {
				e.preventDefault();
				document
					.querySelector<HTMLButtonElement>('[data-model-selector-trigger="true"]')
					?.click();
			} else if (e.shiftKey && e.key.toLowerCase() === "b") {
				e.preventDefault();
				setActiveView("brain");
				setBrainChatRequested(true);
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [setActiveView, setBrainChatRequested]);

	return (
		<div
			data-testid="app-shell"
			className="flex h-dvh w-full overflow-hidden bg-background text-foreground"
		>
			{isDesktop && !canvasOpen ? (
				<DesktopSidebar
					collapsed={collapsed}
					onToggleCollapse={toggleCollapsed}
					activeConversationId={activeConversationId}
				/>
			) : null}

			<div className="flex min-w-0 flex-1 flex-col">
				{isDesktop ? (
					<header className="flex h-[52px] shrink-0 items-center justify-between gap-2 px-3">
						<div className="flex min-w-0 items-center gap-1">
							{canvasOpen ? (
								<button
									type="button"
									aria-label="Show sidebar"
									title="Close canvas & show sidebar"
									onClick={() => {
										closeCanvas();
										if (collapsed) toggleCollapsed();
									}}
									className="inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-[var(--sidebar-hover)] hover:text-foreground"
								>
									<SidebarToggleIcon className="size-[18px]" />
								</button>
							) : null}
							{modelSlot ?? null}
						</div>

						<div className="flex shrink-0 items-center gap-1">
							<button
								type="button"
								aria-label="Toggle temporary chat"
								aria-pressed={temporaryChat}
								title={
									temporaryChat ? "Exit temporary chat" : "Temporary chat"
								}
								onClick={() => {
									toggleTemporaryChat();
									if (!temporaryChat) setActiveConversationId(null);
								}}
								className={cn(
									"inline-flex size-9 items-center justify-center rounded-lg transition-colors",
									temporaryChat
										? "bg-purple-500/15 text-purple-400"
										: "text-muted-foreground hover:bg-[var(--sidebar-hover)] hover:text-foreground",
								)}
							>
								<TemporaryChatIcon className="size-[18px]" />
							</button>

							<button
								type="button"
								aria-label="Toggle canvas"
								aria-pressed={canvasOpen}
								title="Canvas"
								onClick={() => (canvasOpen ? closeCanvas() : openCanvas())}
								className={cn(
									"inline-flex size-9 items-center justify-center rounded-lg transition-colors",
									canvasOpen
										? "bg-[var(--sidebar-active)] text-foreground"
										: "text-muted-foreground hover:bg-[var(--sidebar-hover)] hover:text-foreground",
								)}
							>
								<CanvasIcon className="size-[18px]" />
							</button>

							<ModelRouterSettingsButton conversationId={activeConversationId} />
						</div>
					</header>
				) : (
					<header className="flex h-12 shrink-0 items-center justify-between gap-1 px-2">
						<button
							type="button"
							aria-label="Open menu"
							onClick={() => setDrawerOpen(true)}
							className="inline-flex size-10 items-center justify-center rounded-lg text-foreground transition-colors hover:bg-[var(--sidebar-hover)]"
						>
							<MobileMenuIcon className="size-5" />
						</button>
						<div className="flex min-w-0 flex-1 items-center justify-center px-1">
							{modelSlot ?? (
								<span className="truncate text-[15px] font-semibold">
									OpenGPT
								</span>
							)}
						</div>
						<div className="flex items-center gap-0.5">
							<button
								type="button"
								aria-label="Toggle temporary chat"
								aria-pressed={temporaryChat}
								onClick={() => {
									toggleTemporaryChat();
									if (!temporaryChat) setActiveConversationId(null);
								}}
								className={cn(
									"inline-flex size-9 items-center justify-center rounded-lg transition-colors",
									temporaryChat
										? "bg-purple-500/15 text-purple-400"
										: "text-muted-foreground hover:bg-[var(--sidebar-hover)]",
								)}
							>
								<TemporaryChatIcon className="size-[18px]" />
							</button>
							<button
								type="button"
								aria-label="New chat"
								onClick={() => void handleNewChat()}
								className="inline-flex size-10 items-center justify-center rounded-lg text-foreground transition-colors hover:bg-[var(--sidebar-hover)]"
							>
								<NewChatIcon className="size-[18px]" />
							</button>
						</div>
					</header>
				)}

				<div className="flex min-h-0 flex-1 overflow-hidden">
					<div className="flex min-w-0 flex-1 flex-col overflow-hidden">
						{children}
					</div>
					<CanvasPanel activeConversationId={activeConversationId} />
				</div>
			</div>

			{!isDesktop ? (
				<MobileDrawer
					open={drawerOpen}
					onOpenChange={setDrawerOpen}
					activeConversationId={activeConversationId}
				/>
			) : null}

			<SearchModal />
			<SettingsModal />
			<VoiceModeModal activeConversationId={activeConversationId} />
			<WorkspaceModals />
			<FilePreviewModal />
		</div>
	);
}
