"use client";

import { useEffect, useState } from "react";
import {
	Archive,
	Brain,
	Folder,
	Keyboard,
	Moon,
	Plus,
	Settings,
	Sparkles,
	Sun,
} from "lucide-react";

import {
	ChatGPTLogo,
	LibraryIcon,
	NewChatIcon,
	SearchIcon,
	SidebarToggleIcon,
} from "@/components/icons/chatgpt-icons";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { getDesktopApi, type OpencodeStatusInfo } from "@/lib/desktop";
import { applyTheme, type ThemePreference } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/stores/chat-store";
import { useSettingsStore } from "@/stores/settings-store";
import { useUiStore } from "@/stores/ui-store";
import { ConversationList } from "./conversation-list";

export interface SidebarContentProps {
	activeConversationId?: string;
	/** Desktop collapsed (mini-rail) mode. */
	collapsed?: boolean;
	/** Desktop collapse toggle; hidden in the mobile drawer (undefined). */
	onToggleCollapse?: () => void;
	/** Called on navigate/new-chat (mobile drawer closes itself). */
	onNavigate?: () => void;
}

function accountInitials(name?: string | null, email?: string | null): string {
	const cleanName = (name ?? "").trim();
	if (cleanName) {
		const parts = cleanName.split(/\s+/);
		if (parts.length >= 2) {
			return `${parts[0]!.charAt(0)}${parts[1]!.charAt(0)}`.toUpperCase();
		}
		return cleanName.slice(0, 2).toUpperCase();
	}
	const cleanEmail = (email ?? "").trim();
	return cleanEmail.charAt(0).toUpperCase() || "H";
}

function displayUserName(name?: string | null, email?: string | null): string {
	if (name && name.trim()) return name.trim();
	if (email && email.includes("@")) return email.split("@")[0] ?? "Workspace";
	return "Local Owner";
}

export function SidebarContent({
	activeConversationId,
	collapsed = false,
	onToggleCollapse,
	onNavigate,
}: SidebarContentProps) {
	const createConversation = useChatStore((s) => s.createConversation);
	const projects = useChatStore((s) => s.projects);

	const activeView = useUiStore((s) => s.activeView);
	const activeProjectId = useUiStore((s) => s.activeProjectId);
	const setActiveView = useUiStore((s) => s.setActiveView);
	const setActiveConversationId = useUiStore((s) => s.setActiveConversationId);
	const setSearchOpen = useUiStore((s) => s.setSearchOpen);
	const openSettings = useUiStore((s) => s.openSettings);
	const setShortcutsOpen = useUiStore((s) => s.setShortcutsOpen);
	const setArchivedOpen = useUiStore((s) => s.setArchivedOpen);
	const setNewProjectOpen = useUiStore((s) => s.setNewProjectOpen);
	const toggleTemporaryChat = useUiStore((s) => s.toggleTemporaryChat);

	const [newChatError, setNewChatError] = useState<string | null>(null);
	const [ocStatus, setOcStatus] = useState<OpencodeStatusInfo | null>(null);
	const settings = useSettingsStore((s) => s.settings);
	const saveSettings = useSettingsStore((s) => s.save);
	const currentTheme = settings?.theme ?? "dark";

	function setQuickTheme(next: ThemePreference) {
		applyTheme(next);
		void saveSettings({ theme: next });
	}
	const name = "Himal Thapa";
	const initials = "HT";

	useEffect(() => {
		void getDesktopApi()
			.getOpencodeStatus()
			.then(setOcStatus)
			.catch(() => undefined);
	}, []);

	async function handleNewChat(): Promise<void> {
		setNewChatError(null);
		toggleTemporaryChat(false);
		try {
			const conversation = await createConversation();
			setActiveConversationId(conversation.id);
			onNavigate?.();
		} catch (error) {
			setNewChatError(
				error instanceof Error && error.message === "no_model_configured"
					? "No model configured. Configure OpenCode or add an API key in Settings."
					: "Could not start a new chat. Please try again.",
			);
		}
	}

	const navButtonClass = (isActive: boolean) =>
		cn(
			"flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13.5px] font-normal transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30",
			isActive
				? "bg-[var(--sidebar-active)] text-foreground"
				: "text-sidebar-foreground hover:bg-[var(--sidebar-hover)]",
		);

	const accountTrigger = collapsed ? (
		<button
			type="button"
			aria-label="Account"
			title={name}
			className="flex size-9 items-center justify-center rounded-full bg-[#c2410c] text-xs font-semibold text-white transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30"
		>
			{initials}
		</button>
	) : (
		<button
			type="button"
			className="flex w-full min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-[var(--sidebar-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30"
		>
			<span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#c2410c] text-xs font-semibold text-white">
				{initials}
			</span>
			<span className="min-w-0 flex-1">
				<span className="block truncate text-[13px] font-medium leading-tight text-foreground">
					{name}
				</span>
				<span className="block truncate text-[11px] leading-tight text-muted-foreground">
					{ocStatus?.connected
						? `OpenCode · ${ocStatus.modelCount} models`
						: "Local Windows"}
				</span>
			</span>
		</button>
	);

	if (collapsed) {
		return (
			<div className="flex h-full min-h-0 flex-col items-center bg-sidebar py-2.5 text-sidebar-foreground">
				<div className="flex flex-col items-center gap-1">
					<button
						type="button"
						aria-label={onToggleCollapse ? "Expand sidebar" : "OpenGPT home"}
						title={onToggleCollapse ? "Open sidebar" : "OpenGPT"}
						onClick={() => {
							if (onToggleCollapse) onToggleCollapse();
							else setActiveConversationId(null);
						}}
						className="group/logo relative flex size-9 items-center justify-center rounded-lg text-foreground transition-colors hover:bg-[var(--sidebar-hover)]"
					>
						<ChatGPTLogo
							className={cn(
								"size-5 transition-opacity duration-150",
								onToggleCollapse && "group-hover/logo:opacity-0 group-focus-visible/logo:opacity-0",
							)}
						/>
						{onToggleCollapse ? (
							<SidebarToggleIcon className="absolute size-[18px] text-foreground opacity-0 transition-opacity duration-150 group-hover/logo:opacity-100 group-focus-visible/logo:opacity-100" />
						) : null}
					</button>
					<button
						type="button"
						aria-label="New chat"
						title="New chat"
						onClick={() => void handleNewChat()}
						className="flex size-9 items-center justify-center rounded-lg text-sidebar-foreground transition-colors hover:bg-[var(--sidebar-hover)]"
					>
						<NewChatIcon className="size-[18px]" />
					</button>
					<button
						type="button"
						aria-label="Search chats"
						title="Search chats (Ctrl+K)"
						onClick={() => setSearchOpen(true)}
						className="flex size-9 items-center justify-center rounded-lg text-sidebar-foreground transition-colors hover:bg-[var(--sidebar-hover)]"
					>
						<SearchIcon className="size-[18px]" />
					</button>
					<button
						type="button"
						aria-label="Second Brain"
						title="Second Brain"
						onClick={() => setActiveView("brain")}
						className={cn(
							"flex size-9 items-center justify-center rounded-lg text-sidebar-foreground transition-colors hover:bg-[var(--sidebar-hover)]",
							activeView === "brain" && "bg-[var(--sidebar-active)]",
						)}
					>
						<Brain className="size-[18px]" />
					</button>
					<button
						type="button"
						aria-label="Library"
						title="Library"
						onClick={() => setActiveView("library")}
						className="flex size-9 items-center justify-center rounded-lg text-sidebar-foreground transition-colors hover:bg-[var(--sidebar-hover)]"
					>
						<LibraryIcon className="size-[18px]" />
					</button>
				</div>

				<ConversationList
					activeConversationId={activeConversationId}
					onNavigate={onNavigate}
					collapsed
				/>

				<div className="shrink-0 pt-2">
					<DropdownMenu>
						<DropdownMenuTrigger asChild>{accountTrigger}</DropdownMenuTrigger>
						<DropdownMenuContent
							align="start"
							side="right"
							className="min-w-52 rounded-xl border-[var(--popover-border)] bg-[var(--surface-popover)] p-1.5 shadow-xl"
						>
							<DropdownMenuItem
								className="rounded-lg px-2.5 py-2 text-[13px]"
								onSelect={() => openSettings("personalization")}
							>
								<Sparkles className="mr-2 size-4" />
								Personalization
							</DropdownMenuItem>
							<DropdownMenuItem
								className="rounded-lg px-2.5 py-2 text-[13px]"
								onSelect={() => openSettings("general")}
							>
								<Settings className="mr-2 size-4" />
								Settings
							</DropdownMenuItem>
						</DropdownMenuContent>
					</DropdownMenu>
				</div>
			</div>
		);
	}

	return (
		<div className="flex h-full min-h-0 flex-col bg-sidebar text-sidebar-foreground">
			<div className="flex h-[52px] shrink-0 items-center justify-between px-3">
				<button
					type="button"
					onClick={() => {
						toggleTemporaryChat(false);
						setActiveConversationId(null);
						onNavigate?.();
					}}
					className="flex items-center gap-2 rounded-lg px-1.5 py-1 text-foreground transition-colors hover:bg-[var(--sidebar-hover)]"
				>
					<ChatGPTLogo className="size-[22px]" />
					<span className="text-[15px] font-semibold tracking-tight">
						OpenGPT
					</span>
				</button>
				<div className="flex items-center gap-0.5">
					<button
						type="button"
						aria-label="Search chats"
						title="Search chats (Ctrl+K)"
						onClick={() => {
							onNavigate?.();
							setSearchOpen(true);
						}}
						className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-[var(--sidebar-hover)] hover:text-foreground"
					>
						<SearchIcon className="size-[18px]" />
					</button>
					{onToggleCollapse ? (
						<button
							type="button"
							aria-label="Collapse sidebar"
							title="Close sidebar"
							onClick={onToggleCollapse}
							className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-[var(--sidebar-hover)] hover:text-foreground"
						>
							<SidebarToggleIcon className="size-[18px]" />
						</button>
					) : null}
				</div>
			</div>

			<div className="shrink-0 space-y-0.5 px-2 pb-2">
				<button
					type="button"
					onClick={() => void handleNewChat()}
					className={navButtonClass(false)}
				>
					<NewChatIcon className="size-[17px] shrink-0" />
					<span>New chat</span>
				</button>
				<button
					type="button"
					onClick={() => {
						setActiveView("brain");
						onNavigate?.();
					}}
					className={navButtonClass(activeView === "brain")}
				>
					<Brain className="size-[17px] shrink-0" />
					<span>Second Brain</span>
				</button>
				<button
					type="button"
					onClick={() => {
						setActiveView("library");
						onNavigate?.();
					}}
					className={navButtonClass(activeView === "library")}
				>
					<LibraryIcon className="size-[17px] shrink-0" />
					<span>Library</span>
				</button>

				{newChatError ? (
					<p role="alert" className="px-2 pt-1 text-xs text-red-400">
						{newChatError}
					</p>
				) : null}
			</div>

			<div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
				<div className="px-2 pb-2 pt-1">
					<div className="flex items-center justify-between px-2.5 py-1">
						<span className="text-[11px] font-medium text-muted-foreground">
							Projects
						</span>
						<button
							type="button"
							aria-label="New project"
							title="New project"
							onClick={() => setNewProjectOpen(true)}
							className="inline-flex size-5 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-[var(--sidebar-hover)] hover:text-foreground"
						>
							<Plus className="size-3.5" />
						</button>
					</div>
					{projects.length === 0 ? (
						<button
							type="button"
							onClick={() => setNewProjectOpen(true)}
							className="w-full rounded-lg px-2.5 py-1.5 text-left text-[13px] text-muted-foreground transition-colors hover:bg-[var(--sidebar-hover)] hover:text-foreground"
						>
							No projects
						</button>
					) : (
						<ul className="space-y-0.5">
							{projects.map((project) => {
								const isProjActive =
									activeView === "project" && activeProjectId === project.id;
								return (
									<li key={project.id}>
										<button
											type="button"
											onClick={() => {
												setActiveView("project", project.id);
												onNavigate?.();
											}}
											className={navButtonClass(isProjActive)}
										>
											<Folder
												className="size-4 shrink-0"
												style={{ color: project.color ?? "#3b82f6" }}
											/>
											<span className="truncate">{project.name}</span>
										</button>
									</li>
								);
							})}
						</ul>
					)}
				</div>

				<ConversationList
					activeConversationId={activeConversationId}
					onNavigate={onNavigate}
				/>
			</div>

			<div className="shrink-0 space-y-2 border-t border-sidebar-border px-2.5 py-2.5">
				<DropdownMenu>
					<DropdownMenuTrigger asChild>{accountTrigger}</DropdownMenuTrigger>
					<DropdownMenuContent
						align="start"
						side="top"
						className="min-w-56 rounded-xl border-[var(--popover-border)] bg-[var(--surface-popover)] p-1.5 shadow-xl"
					>
						<DropdownMenuItem
							className="rounded-lg px-2.5 py-2 text-[13px]"
							onSelect={() => {
								onNavigate?.();
								openSettings("personalization");
							}}
						>
							<Sparkles className="mr-2 size-4" />
							Personalization
						</DropdownMenuItem>
						<DropdownMenuItem
							className="rounded-lg px-2.5 py-2 text-[13px]"
							onSelect={() => {
								onNavigate?.();
								openSettings("general");
							}}
						>
							<Settings className="mr-2 size-4" />
							Settings
						</DropdownMenuItem>
						<DropdownMenuItem
							className="rounded-lg px-2.5 py-2 text-[13px]"
							onSelect={() => {
								onNavigate?.();
								setArchivedOpen(true);
							}}
						>
							<Archive className="mr-2 size-4" />
							Archived chats
						</DropdownMenuItem>
						<DropdownMenuItem
							className="rounded-lg px-2.5 py-2 text-[13px]"
							onSelect={() => {
								onNavigate?.();
								setShortcutsOpen(true);
							}}
						>
							<Keyboard className="mr-2 size-4" />
							Keyboard shortcuts
						</DropdownMenuItem>
						<DropdownMenuSeparator />
						<div className="px-2 py-1.5">
							<p className="mb-1.5 text-[11px] font-medium text-muted-foreground">
								Appearance
							</p>
							<div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-0.5">
								{(
									[
										{ id: "light", label: "Light", Icon: Sun },
										{ id: "dark", label: "Dark", Icon: Moon },
										{ id: "oled", label: "OLED", Icon: Moon },
									] as const
								).map((opt) => {
									const active = currentTheme === opt.id;
									return (
										<button
											key={opt.id}
											type="button"
											onClick={() => setQuickTheme(opt.id)}
											className={cn(
												"flex items-center justify-center gap-1 rounded-md py-1 text-[11px] font-medium transition-colors",
												active
													? "bg-background text-foreground shadow-xs"
													: "text-muted-foreground hover:text-foreground",
											)}
										>
											<opt.Icon className="size-3" />
											{opt.label}
										</button>
									);
								})}
							</div>
						</div>
					</DropdownMenuContent>
				</DropdownMenu>
			</div>
		</div>
	);
}

export interface DesktopSidebarProps {
	collapsed: boolean;
	onToggleCollapse: () => void;
	activeConversationId?: string;
}

/** Static >=1024px sidebar: w-[260px] expanded / w-[52px] collapsed. */
export function DesktopSidebar({
	collapsed,
	onToggleCollapse,
	activeConversationId,
}: DesktopSidebarProps) {
	return (
		<aside
			data-testid="desktop-sidebar"
			aria-label="Sidebar"
			className={cn(
				"flex h-full shrink-0 flex-col border-r border-sidebar-border motion-safe:transition-[width] motion-safe:duration-200",
				collapsed ? "w-[52px]" : "w-[260px]",
			)}
		>
			<SidebarContent
				activeConversationId={activeConversationId}
				collapsed={collapsed}
				onToggleCollapse={onToggleCollapse}
			/>
		</aside>
	);
}
