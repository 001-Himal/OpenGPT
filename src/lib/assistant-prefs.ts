import { z } from "zod";

export const ResponseVerbositySchema = z.enum(["concise", "balanced", "detailed"]);
export const PersonaStyleSchema = z.enum([
	"natural",
	"teacher",
	"engineer",
	"socratic",
	"concise_pro",
]);

export const AssistantPrefsSchema = z.object({
	/** Automatically detect user intent & pick best mode/format. */
	autoIntentEnabled: z.boolean().default(true),
	/** Default depth/length of answers. */
	responseVerbosity: ResponseVerbositySchema.default("balanced"),
	/** Default interaction voice/persona. */
	personaStyle: PersonaStyleSchema.default("natural"),
	/** Interleave compact Bento/OpenUI/charts when helpful (never gratuitous dashboards). */
	richUiEnabled: z.boolean().default(true),
	/** Use soft creamy pastel numbered pills and subtle card tints. */
	pastelColorsEnabled: z.boolean().default(true),
	/** Use progressive teaching workflow (analogies, examples, misconception checks). */
	teachingModeHelpers: z.boolean().default(true),
	/** Allow instant-reveal MCQs (`quiz`) and persistent checklists (`checklist`). */
	interactiveStudyEnabled: z.boolean().default(true),
	/** Allow `mermaid` architecture, flow, ER, and sequence diagrams. */
	diagramsEnabled: z.boolean().default(true),
	/** Allow interactive `map` cards with pins, routes, and itineraries. */
	mapsEnabled: z.boolean().default(true),
	/** Allow live web reference image search (`search_images` tool & `images` galleries). */
	imageSearchEnabled: z.boolean().default(true),
	/** Allow live `web_search` and `fetch_webpage` tools. */
	webSearchEnabled: z.boolean().default(true),
	/** Allow `calculate` and sandboxed `run_code` tools. */
	codeToolsEnabled: z.boolean().default(true),
	/** Inject Second Brain / cross-chat context and allow `search_memories` / `save_memory`. */
	memoryEnabled: z.boolean().default(true),
	/** Run non-blocking post-turn Second Brain Dreaming extraction. */
	brainDreamingEnabled: z.boolean().default(true),
	/** Respectfully challenge weak assumptions and show trade-offs instead of agreeing blindly. */
	criticalThinkingEnabled: z.boolean().default(true),
	/** Avoid ending every answer with an unnecessary trailing question. */
	avoidTrailingQuestions: z.boolean().default(true),
});

export type AssistantPrefs = z.infer<typeof AssistantPrefsSchema>;
export type ResponseVerbosity = z.infer<typeof ResponseVerbositySchema>;
export type PersonaStyle = z.infer<typeof PersonaStyleSchema>;

export const DEFAULT_ASSISTANT_PREFS: AssistantPrefs =
	AssistantPrefsSchema.parse({});

export function normalizeAssistantPrefs(raw: unknown): AssistantPrefs {
	if (!raw || typeof raw !== "object") {
		return { ...DEFAULT_ASSISTANT_PREFS };
	}
	const src = raw as Record<string, unknown>;
	const merged: Record<string, unknown> = { ...DEFAULT_ASSISTANT_PREFS };
	for (const key of Object.keys(DEFAULT_ASSISTANT_PREFS) as Array<
		keyof AssistantPrefs
	>) {
		if (key in src && src[key] !== undefined) {
			merged[key] = src[key];
		}
	}
	const parsed = AssistantPrefsSchema.safeParse(merged);
	return parsed.success ? parsed.data : { ...DEFAULT_ASSISTANT_PREFS };
}

export interface AssistantToggleMeta {
	key: Exclude<keyof AssistantPrefs, "responseVerbosity" | "personaStyle">;
	group: "style" | "visuals" | "tools" | "memory";
	label: string;
	description: string;
}

export const ASSISTANT_TOGGLE_GROUPS: Array<{
	id: AssistantToggleMeta["group"];
	title: string;
	description: string;
}> = [
	{
		id: "style",
		title: "Reasoning & Interaction",
		description: "How OpenGPT detects intent, teaches, and collaborates.",
	},
	{
		id: "visuals",
		title: "Rich UI & Visual Blocks",
		description: "Control which interactive components appear in responses.",
	},
	{
		id: "tools",
		title: "Tools & Web Grounding",
		description: "Enable or restrict live web, image, math, and sandbox tools.",
	},
	{
		id: "memory",
		title: "Memory & Second Brain",
		description: "Control personal context recall and background extraction.",
	},
];

export const ASSISTANT_TOGGLE_ITEMS: AssistantToggleMeta[] = [
	{
		key: "autoIntentEnabled",
		group: "style",
		label: "Auto-detect intent & mode",
		description: "Automatically choose teaching, research, coding, math, planning, or chat style.",
	},
	{
		key: "teachingModeHelpers",
		group: "style",
		label: "Adaptive teaching pipeline",
		description: "Break lessons into objectives, analogies, examples, misconception checks, and progression.",
	},
	{
		key: "criticalThinkingEnabled",
		group: "style",
		label: "Challenge weak assumptions",
		description: "Compare trade-offs and push back respectfully instead of agreeing blindly.",
	},
	{
		key: "avoidTrailingQuestions",
		group: "style",
		label: "Skip unnecessary trailing questions",
		description: "Stop ending every answer with a generic follow-up question.",
	},
	{
		key: "richUiEnabled",
		group: "visuals",
		label: "Proactive Bento & OpenUI widgets",
		description: "Mix compact cards, tabs, tables, and charts naturally with prose when helpful.",
	},
	{
		key: "pastelColorsEnabled",
		group: "visuals",
		label: "Soft creamy pastel accents",
		description: "Style numbered lists and cards with light, airy pastel pills and tints.",
	},
	{
		key: "interactiveStudyEnabled",
		group: "visuals",
		label: "Interactive quizzes & checklists",
		description: "Generate instant-reveal MCQs and persistent study checklists.",
	},
	{
		key: "diagramsEnabled",
		group: "visuals",
		label: "Architecture & flow diagrams (Mermaid)",
		description: "Render flowcharts, sequence, state, and ER diagrams safely as SVGs.",
	},
	{
		key: "mapsEnabled",
		group: "visuals",
		label: "Interactive maps & routes",
		description: "Display OpenStreetMap pins, stop sequences, and route notes for places/trips.",
	},
	{
		key: "imageSearchEnabled",
		group: "tools",
		label: "Web reference images",
		description: "Allow searching Wikimedia/Openverse for attributed reference images in galleries.",
	},
	{
		key: "webSearchEnabled",
		group: "tools",
		label: "Live web search & page reader",
		description: "Allow web_search and fetch_webpage for fresh facts and citations.",
	},
	{
		key: "codeToolsEnabled",
		group: "tools",
		label: "Calculator & JS sandbox",
		description: "Allow calculate and isolated run_code VM tools for verification.",
	},
	{
		key: "memoryEnabled",
		group: "memory",
		label: "Second Brain & memory recall",
		description: "Inject relevant Brain facts and allow search_memories / save_memory.",
	},
	{
		key: "brainDreamingEnabled",
		group: "memory",
		label: "Post-turn Brain Dreaming",
		description: "Extract durable facts locally after each turn (skips extra hidden LLM calls on :free models to prevent rate limits).",
	},
];

export const VERBOSITY_OPTIONS: Array<{
	value: ResponseVerbosity;
	label: string;
	hint: string;
}> = [
	{ value: "concise", label: "Concise", hint: "Tight, direct answers first." },
	{ value: "balanced", label: "Balanced", hint: "Concise default, deep when needed." },
	{ value: "detailed", label: "Detailed", hint: "Thorough explanations & examples." },
];

export const PERSONA_OPTIONS: Array<{
	value: PersonaStyle;
	label: string;
}> = [
	{ value: "natural", label: "Natural" },
	{ value: "teacher", label: "Teacher" },
	{ value: "engineer", label: "Engineer" },
	{ value: "socratic", label: "Socratic" },
	{ value: "concise_pro", label: "Direct Pro" },
];
