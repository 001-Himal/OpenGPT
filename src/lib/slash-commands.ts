import type { ComposerMode } from "@/stores/ui-store";

export interface SlashCommandDef {
	id: string;
	command: string;
	label: string;
	description: string;
	category: "Mode" | "Create" | "Action";
	action:
		| { type: "mode"; mode: ComposerMode }
		| { type: "insert"; template: string }
		| { type: "view"; view: "brain" | "library" | "settings" | "canvas" }
		| { type: "new-chat" }
		| { type: "clear" };
}

export const SLASH_COMMANDS: SlashCommandDef[] = [
	{
		id: "think",
		command: "/think",
		label: "Think",
		description: "Toggle deep step-by-step reasoning",
		category: "Mode",
		action: { type: "mode", mode: "think" },
	},
	{
		id: "search",
		command: "/search",
		label: "Web search",
		description: "Ground answer with live web search",
		category: "Mode",
		action: { type: "mode", mode: "search" },
	},
	{
		id: "research",
		command: "/research",
		label: "Deep research",
		description: "Multi-angle cited research report",
		category: "Mode",
		action: { type: "mode", mode: "deep-research" },
	},
	{
		id: "study",
		command: "/study",
		label: "Study & learn",
		description: "Progressive lesson with examples & quiz",
		category: "Mode",
		action: { type: "mode", mode: "study" },
	},
	{
		id: "canvas",
		command: "/canvas",
		label: "Canvas",
		description: "Open side-by-side writing/code editor",
		category: "Mode",
		action: { type: "view", view: "canvas" },
	},
	{
		id: "quiz",
		command: "/quiz",
		label: "Interactive quiz",
		description: "Generate MCQs with mastery tracking",
		category: "Create",
		action: { type: "insert", template: "Create an interactive quiz about " },
	},
	{
		id: "diagram",
		command: "/diagram",
		label: "Mermaid diagram",
		description: "Visualize architecture or workflow",
		category: "Create",
		action: { type: "insert", template: "Draw a Mermaid diagram explaining " },
	},
	{
		id: "table",
		command: "/table",
		label: "Comparison table",
		description: "Compare options side by side",
		category: "Create",
		action: { type: "insert", template: "Create a comparison table of " },
	},
	{
		id: "bento",
		command: "/bento",
		label: "Bento cards",
		description: "Compact multi-column summary cards",
		category: "Create",
		action: { type: "insert", template: "Summarize with compact bento cards: " },
	},
	{
		id: "map",
		command: "/map",
		label: "Interactive map",
		description: "Plot places, trips, or routes",
		category: "Create",
		action: { type: "insert", template: "Show an interactive map and route for " },
	},
	{
		id: "images",
		command: "/images",
		label: "Reference images",
		description: "Find real attributed web images",
		category: "Create",
		action: { type: "insert", template: "Find reference images of " },
	},
	{
		id: "code",
		command: "/code",
		label: "Write code",
		description: "Draft clean, runnable code",
		category: "Create",
		action: { type: "insert", template: "Write clean code for " },
	},
	{
		id: "summarize",
		command: "/summarize",
		label: "Summarize",
		description: "Distill text into crisp key points",
		category: "Create",
		action: { type: "insert", template: "Summarize concisely: " },
	},
	{
		id: "brain",
		command: "/brain",
		label: "Second Brain",
		description: "Open memory & knowledge graph",
		category: "Action",
		action: { type: "view", view: "brain" },
	},
	{
		id: "library",
		command: "/library",
		label: "Library",
		description: "Browse saved files & artifacts",
		category: "Action",
		action: { type: "view", view: "library" },
	},
	{
		id: "settings",
		command: "/settings",
		label: "Settings",
		description: "Open preferences & providers",
		category: "Action",
		action: { type: "view", view: "settings" },
	},
	{
		id: "new",
		command: "/new",
		label: "New chat",
		description: "Start a fresh conversation",
		category: "Action",
		action: { type: "new-chat" },
	},
	{
		id: "clear",
		command: "/clear",
		label: "Clear prompt",
		description: "Reset composer text and mode",
		category: "Action",
		action: { type: "clear" },
	},
];

export function matchSlashCommands(input: string): SlashCommandDef[] {
	if (!input.startsWith("/")) return [];
	// Stop showing menu once the user types whitespace after the command token
	if (/\s/.test(input)) return [];
	const query = input.slice(1).toLowerCase();
	if (!query) return SLASH_COMMANDS;
	return SLASH_COMMANDS.filter(
		(cmd) =>
			cmd.command.slice(1).toLowerCase().includes(query) ||
			cmd.label.toLowerCase().includes(query) ||
			cmd.description.toLowerCase().includes(query),
	);
}
