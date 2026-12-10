"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
	LogOut,
	PanelLeftClose,
	PanelLeftOpen,
	Settings,
	SquarePen,
} from "lucide-react";

import { useAuthStore } from "@/stores/auth-store";
import { useChatStore } from "@/stores/chat-store";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ConversationList } from "./conversation-list";

export interface SidebarContentProps {
	activeConversationId?: string;
	/** Desktop collapsed (icon-only) mode. */
	collapsed?: boolean;
	/** Desktop collapse toggle; hidden in the mobile drawer (undefined). */
	onToggleCollapse?: () => void;
	/** Called on navigate/new-chat (mobile drawer closes itself). */
	onNavigate?: () => void;
}

function accountInitial(email: string): string {
	return email.trim().charAt(0).toUpperCase() || "?";
}

/**
 * Shared sidebar body for the desktop static sidebar and the mobile
 * drawer (Task 7 brief): title, New chat, history list, account footer.
 * New chat creates a real conversation server-backed (Task 9) and
 * navigates to it; failures surface as inline alert text under the button.
 */
export function SidebarContent({
	activeConversationId,
	collapsed = false,
	onToggleCollapse,
	onNavigate,
}: SidebarContentProps) {
	const router = useRouter();
	const user = useAuthStore((s) => s.user);
	const signOut = useAuthStore((s) => s.signOut);
	const createConversation = useChatStore((s) => s.createConversation);
	const [newChatError, setNewChatError] = useState<string | null>(null);
	const email = user?.email ?? "";

	async function handleSignOut(): Promise<void> {
		await signOut();
		onNavigate?.();
		router.replace("/sign-in");
	}

	async function handleNewChat(): Promise<void> {
		setNewChatError(null);
		try {
			const conversation = await createConversation();
			onNavigate?.();
			router.push(`/chat/${conversation.id}`);
		} catch (error) {
			setNewChatError(
				error instanceof Error && error.message === "no_model_configured"
					? "No model configured. Add an API key in Settings."
					: "Could not start a new chat. Please try again.",
			);
		}
	}

	const accountTrigger = collapsed ? (
		<button
			type="button"
			aria-label={email ? `Account ${email}` : "Account"}
			title={email}
			className="flex h-11 w-11 items-center justify-center rounded-full bg-muted text-sm font-semibold transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30"
		>
			{accountInitial(email)}
		</button>
	) : (
		<button
			type="button"
			className="flex min-h-11 w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/30"
		>
			<span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold">
				{accountInitial(email)}
			</span>
			<span className="min-w-0 flex-1 truncate">{email}</span>
		</button>
	);

	return (
		<div className="flex h-full min-h-0 flex-col bg-sidebar text-sidebar-foreground">
			<div
				className={cn(
					"flex shrink-0 items-center gap-2 px-3 pb-1 pt-3",
					collapsed ? "flex-col justify-center px-2" : "justify-between",
				)}
			>
				{collapsed ? (
					<span className="text-sm font-bold" aria-hidden="true">
						H
					</span>
				) : (
					<span className="truncate px-1 text-base font-bold tracking-tight">
						HIMAL AI
					</span>
				)}
				{onToggleCollapse ? (
					<Button
						type="button"
						variant="ghost"
						size="icon"
						aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
						title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
						onClick={onToggleCollapse}
						className="shrink-0"
					>
						{collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
					</Button>
				) : null}
			</div>

			<div className={cn("shrink-0 px-3 py-2", collapsed && "px-2")}>
				{collapsed ? (
					<Button
						type="button"
						variant="ghost"
						size="icon"
						aria-label="New chat"
						title="New chat"
						onClick={() => void handleNewChat()}
						className="w-full"
					>
						<SquarePen />
					</Button>
				) : (
					<Button
						type="button"
						variant="ghost"
						onClick={() => void handleNewChat()}
						className="min-h-11 w-full justify-start font-normal"
					>
						<SquarePen />
						New chat
					</Button>
				)}
				{newChatError ? (
					<p role="alert" className="px-1 pt-1 text-xs text-muted-foreground">
						{newChatError}
					</p>
				) : null}
			</div>

			<ConversationList
				activeConversationId={activeConversationId}
				onNavigate={onNavigate}
				collapsed={collapsed}
			/>

			<div
				className={cn(
					"shrink-0 border-t border-border p-3",
					collapsed && "flex justify-center p-2",
				)}
			>
				<DropdownMenu>
					<DropdownMenuTrigger asChild>{accountTrigger}</DropdownMenuTrigger>
					<DropdownMenuContent align={collapsed ? "center" : "start"} className="min-w-48">
						<DropdownMenuItem
							onSelect={() => {
								onNavigate?.();
								router.push("/settings");
							}}
						>
							<Settings />
							Settings
						</DropdownMenuItem>
						<DropdownMenuSeparator />
						<DropdownMenuItem onSelect={() => void handleSignOut()}>
							<LogOut />
							Sign out
						</DropdownMenuItem>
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

/** Static ≥1024 sidebar: w-72 expanded / w-[68px] collapsed (Task 7). */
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
				"flex h-full shrink-0 flex-col border-r border-border motion-safe:transition-[width] motion-safe:duration-200",
				collapsed ? "w-[68px]" : "w-72",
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
