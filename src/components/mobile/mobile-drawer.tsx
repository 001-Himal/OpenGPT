"use client";

import { SidebarContent } from "@/components/sidebar/desktop-sidebar";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";

export interface MobileDrawerProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	activeConversationId?: string;
}

/** <1024px drawer: left Sheet hosting the ChatGPT sidebar. */
export function MobileDrawer({
	open,
	onOpenChange,
	activeConversationId,
}: MobileDrawerProps) {
	return (
		<Sheet open={open} onOpenChange={onOpenChange}>
			<SheetContent
				side="left"
				className="w-[82vw] max-w-[300px] border-r border-sidebar-border bg-sidebar p-0"
			>
				<SheetTitle className="sr-only">Menu</SheetTitle>
				<SidebarContent
					activeConversationId={activeConversationId}
					onNavigate={() => onOpenChange(false)}
				/>
			</SheetContent>
		</Sheet>
	);
}
