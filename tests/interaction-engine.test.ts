import { describe, expect, it } from "vitest";

import {
	buildInteractionSystemPrompt,
	classifyIntent,
} from "../electron/interaction-engine";
import { getEnabledDesktopTools } from "../electron/tools";
import {
	DEFAULT_ASSISTANT_PREFS,
	normalizeAssistantPrefs,
} from "../src/lib/assistant-prefs";
import { ContentBlockSchema } from "../src/lib/blocks";

describe("Interaction engine & response planner", () => {
	it("keeps simple greetings plain markdown with no UI chrome", () => {
		const plan = classifyIntent("hi");
		expect(plan.intents).toEqual(["conversation"]);
		expect(plan.mode).toBe("conversational");
		expect(plan.suggestedBlocks).toEqual(["markdown"]);
		expect(plan.preferPlainProse).toBe(true);
	});

	it("selects teaching mode, mermaid diagram, and quiz when teaching DNS", () => {
		const plan = classifyIntent("Teach me how DNS works step-by-step");
		expect(plan.mode).toBe("teaching");
		expect(plan.intents).toContain("teaching");
		expect(plan.suggestedBlocks).toContain("mermaid");
		expect(plan.suggestedBlocks).toContain("quiz");
	});

	it("selects map and checklist for travel planning and respects disabled toggles", () => {
		const onPlan = classifyIntent("Plan a 3 day trip itinerary to Kyoto");
		expect(onPlan.suggestedBlocks).toContain("map");
		expect(onPlan.suggestedBlocks).toContain("checklist");

		const restricted = normalizeAssistantPrefs({
			mapsEnabled: false,
			imageSearchEnabled: false,
			interactiveStudyEnabled: false,
			diagramsEnabled: false,
			richUiEnabled: false,
		});
		const offPlan = classifyIntent("Plan a 3 day trip itinerary to Kyoto", "default", restricted);
		expect(offPlan.suggestedBlocks).not.toContain("map");
		expect(offPlan.suggestedBlocks).not.toContain("images");
		expect(offPlan.suggestedBlocks).not.toContain("checklist");
	});

	it("gates tools and prompt sections accurately from assistantPrefs", () => {
		const prefs = normalizeAssistantPrefs({
			webSearchEnabled: false,
			imageSearchEnabled: false,
			codeToolsEnabled: false,
			memoryEnabled: false,
			diagramsEnabled: false,
			mapsEnabled: false,
			richUiEnabled: false,
			interactiveStudyEnabled: false,
			personaStyle: "engineer",
			responseVerbosity: "concise",
		});

		const tools = getEnabledDesktopTools(prefs).map((t) => t.function.name);
		expect(tools).toEqual(["search_documents"]);

		const prompt = buildInteractionSystemPrompt({
			prefs,
			plan: classifyIntent("Debug my TypeScript build error", "default", prefs),
			customInstructions: "Always use TypeScript 5 examples.",
			runProviderId: "openrouter",
			runModelId: "google/gemma-4-31b-it:free",
			runDisplayName: "Gemma 4 31B IT (free)",
			runContextWindow: 262144,
			runBudget: 64000,
			theme: "dark",
			composerMode: "default",
			isPreview: true,
		});

		expect(prompt).toContain("Always use TypeScript 5 examples.");
		expect(prompt).toContain("Diagrams disabled by user");
		expect(prompt).toContain("Maps disabled by user");
		expect(prompt).toContain("Web image search disabled by user");
		expect(prompt).toContain("Rich UI cards disabled by user");
		expect(prompt).toContain("Interactive study widgets disabled by user");
	});

	it("normalizes corrupted or partial assistantPrefs safely", () => {
		expect(normalizeAssistantPrefs(null)).toEqual(DEFAULT_ASSISTANT_PREFS);
		expect(normalizeAssistantPrefs({ responseVerbosity: "invalid" })).toEqual(
			DEFAULT_ASSISTANT_PREFS,
		);
		expect(normalizeAssistantPrefs({ mapsEnabled: false }).mapsEnabled).toBe(false);
		expect(normalizeAssistantPrefs({ mapsEnabled: false }).diagramsEnabled).toBe(true);
	});

	it("validates image_gallery, diagram, and map blocks via Zod", () => {
		expect(
			ContentBlockSchema.safeParse({
				type: "image_gallery",
				title: "Refs",
				images: [{ url: "https://example.com/a.jpg", sourceUrl: "https://example.com" }],
			}).success,
		).toBe(true);
		expect(
			ContentBlockSchema.safeParse({
				type: "diagram",
				title: "Flow",
				syntax: "flowchart LR\nA --> B",
			}).success,
		).toBe(true);
		expect(
			ContentBlockSchema.safeParse({
				type: "map",
				title: "Route",
				route: true,
				locations: [{ name: "Stop 1", lat: 35.01, lng: 135.76 }],
			}).success,
		).toBe(true);
	});
});
