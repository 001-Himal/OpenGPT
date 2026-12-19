"use client";

import "@openuidev/react-ui/components.css";

import {
	Component,
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useState,
} from "react";
import { Renderer, type ActionEvent } from "@openuidev/react-lang";
import { ThemeProvider } from "@openuidev/react-ui";
import { openuiChatLibrary } from "@openuidev/react-ui/genui-lib";

import { useBlockRuntime } from "@/components/message-renderer/block-context";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/stores/chat-store";
import { useSettingsStore } from "@/stores/settings-store";

export interface OpenUIBlockPropsInternal {
	lang: string;
}

class OpenUIErrorBoundary extends Component<
	{ fallback: ReactNode; children: ReactNode },
	{ hasError: boolean }
> {
	state = { hasError: false };

	static getDerivedStateFromError(): { hasError: boolean } {
		return { hasError: true };
	}

	componentDidUpdate(prevProps: { fallback: ReactNode; children: ReactNode }) {
		if (prevProps.children !== this.props.children && this.state.hasError) {
			this.setState({ hasError: false });
		}
	}

	render() {
		if (this.state.hasError) return this.props.fallback;
		return this.props.children;
	}
}

function formatFormStateLines(formState?: Record<string, unknown>): string[] {
	if (!formState || typeof formState !== "object") return [];
	const lines: string[] = [];

	const visit = (obj: Record<string, unknown>, prefix = "") => {
		for (const [key, raw] of Object.entries(obj)) {
			if (key.startsWith("$") || raw == null) continue;
			if (
				typeof raw === "object" &&
				!Array.isArray(raw) &&
				"value" in (raw as Record<string, unknown>)
			) {
				const val = (raw as { value?: unknown }).value;
				if (val !== undefined && val !== null && String(val).trim() !== "") {
					const formatted = Array.isArray(val) ? val.join(", ") : String(val);
					lines.push(`- **${key}**: ${formatted}`);
				}
			} else if (typeof raw === "object" && !Array.isArray(raw)) {
				visit(raw as Record<string, unknown>, prefix ? `${prefix}.${key}` : key);
			} else if (String(raw).trim() !== "") {
				const formatted = Array.isArray(raw) ? raw.join(", ") : String(raw);
				lines.push(`- **${prefix ? `${prefix}.` : ""}${key}**: ${formatted}`);
			}
		}
	};

	visit(formState);
	return lines;
}

function useSystemPrefersDark(): boolean {
	const [prefersDark, setPrefersDark] = useState<boolean>(() => {
		if (typeof window === "undefined" || !window.matchMedia) return true;
		return window.matchMedia("(prefers-color-scheme: dark)").matches;
	});

	useEffect(() => {
		if (typeof window === "undefined" || !window.matchMedia) return;
		const mq = window.matchMedia("(prefers-color-scheme: dark)");
		const onChange = () => setPrefersDark(mq.matches);
		mq.addEventListener("change", onChange);
		return () => mq.removeEventListener("change", onChange);
	}, []);

	return prefersDark;
}

const VIBRANT_LIGHT_CHART_PALETTE = [
	"#2563eb",
	"#10b981",
	"#f59e0b",
	"#ec4899",
	"#06b6d4",
	"#8b5cf6",
];

const VIBRANT_DARK_CHART_PALETTE = [
	"#38bdf8",
	"#34d399",
	"#fbbf24",
	"#f472b6",
	"#22d3ee",
	"#a78bfa",
];

const LIGHT_CONTRAST_THEME = {
	background: "oklch(0.985 0.004 250 / 1)",
	foreground: "oklch(1 0 0 / 1)",
	popoverBackground: "oklch(1 0 0 / 1)",
	sunkLight: "oklch(0.965 0.006 250 / 1)",
	sunk: "oklch(0.945 0.008 250 / 1)",
	sunkDeep: "oklch(0.91 0.012 250 / 1)",
	elevatedLight: "oklch(0.965 0.006 250 / 1)",
	elevated: "oklch(0.945 0.008 250 / 1)",
	elevatedStrong: "oklch(0.9 0.014 250 / 1)",
	interactiveAccentDefault: "oklch(0.55 0.22 258 / 1)",
	interactiveAccentHover: "oklch(0.49 0.22 258 / 1)",
	textBrand: "oklch(0.52 0.22 258 / 1)",
	borderDefault: "oklch(0.88 0.01 250 / 1)",
	borderInteractive: "oklch(0.82 0.014 250 / 1)",
	defaultChartPalette: VIBRANT_LIGHT_CHART_PALETTE,
	barChartPalette: VIBRANT_LIGHT_CHART_PALETTE,
	lineChartPalette: VIBRANT_LIGHT_CHART_PALETTE,
	areaChartPalette: VIBRANT_LIGHT_CHART_PALETTE,
	pieChartPalette: VIBRANT_LIGHT_CHART_PALETTE,
	radarChartPalette: VIBRANT_LIGHT_CHART_PALETTE,
	radialChartPalette: VIBRANT_LIGHT_CHART_PALETTE,
	horizontalBarChartPalette: VIBRANT_LIGHT_CHART_PALETTE,
};

const DARK_HARMONIOUS_THEME = {
	background: "oklch(0.18 0.015 255 / 1)",
	foreground: "oklch(0.22 0.018 255 / 1)",
	popoverBackground: "oklch(0.21 0.018 255 / 1)",
	sunkLight: "oklch(0.24 0.02 255 / 1)",
	sunk: "oklch(0.26 0.022 255 / 1)",
	sunkDeep: "oklch(0.30 0.026 255 / 1)",
	elevatedLight: "oklch(0.25 0.02 255 / 1)",
	elevated: "oklch(0.29 0.024 255 / 1)",
	elevatedStrong: "oklch(0.35 0.028 255 / 1)",
	interactiveAccentDefault: "oklch(0.66 0.19 245 / 1)",
	interactiveAccentHover: "oklch(0.72 0.19 245 / 1)",
	textBrand: "oklch(0.74 0.18 235 / 1)",
	borderDefault: "oklch(0.32 0.02 255 / 1)",
	borderInteractive: "oklch(0.42 0.028 255 / 1)",
	defaultChartPalette: VIBRANT_DARK_CHART_PALETTE,
	barChartPalette: VIBRANT_DARK_CHART_PALETTE,
	lineChartPalette: VIBRANT_DARK_CHART_PALETTE,
	areaChartPalette: VIBRANT_DARK_CHART_PALETTE,
	pieChartPalette: VIBRANT_DARK_CHART_PALETTE,
	radarChartPalette: VIBRANT_DARK_CHART_PALETTE,
	radialChartPalette: VIBRANT_DARK_CHART_PALETTE,
	horizontalBarChartPalette: VIBRANT_DARK_CHART_PALETTE,
};

type AccentTone = "sky" | "emerald" | "violet" | "amber" | "rose";

const ACCENT_CARD_STYLES: Record<
	AccentTone,
	{
		darkBorder: string;
		lightBorder: string;
		darkBg: string;
		lightBg: string;
		accentBar: string;
		hex: string;
	}
> = {
	sky: {
		darkBorder: "border-sky-300/20",
		lightBorder: "border-sky-200/85",
		darkBg: "bg-sky-300/[0.05]",
		lightBg: "bg-sky-50/75",
		accentBar: "from-sky-300/80 via-cyan-300/45 to-transparent",
		hex: "oklch(0.68 0.16 235 / 1)",
	},
	emerald: {
		darkBorder: "border-emerald-300/20",
		lightBorder: "border-emerald-200/85",
		darkBg: "bg-emerald-300/[0.05]",
		lightBg: "bg-emerald-50/75",
		accentBar: "from-emerald-300/80 via-teal-300/45 to-transparent",
		hex: "oklch(0.68 0.16 160 / 1)",
	},
	violet: {
		darkBorder: "border-violet-300/20",
		lightBorder: "border-violet-200/85",
		darkBg: "bg-violet-300/[0.05]",
		lightBg: "bg-violet-50/75",
		accentBar: "from-violet-300/80 via-fuchsia-300/45 to-transparent",
		hex: "oklch(0.67 0.17 290 / 1)",
	},
	amber: {
		darkBorder: "border-amber-200/20",
		lightBorder: "border-amber-200/85",
		darkBg: "bg-amber-200/[0.055]",
		lightBg: "bg-amber-50/80",
		accentBar: "from-amber-300/80 via-orange-200/50 to-transparent",
		hex: "oklch(0.76 0.15 78 / 1)",
	},
	rose: {
		darkBorder: "border-rose-300/20",
		lightBorder: "border-rose-200/85",
		darkBg: "bg-rose-300/[0.05]",
		lightBg: "bg-rose-50/75",
		accentBar: "from-rose-300/80 via-pink-300/45 to-transparent",
		hex: "oklch(0.68 0.16 15 / 1)",
	},
};

export type OpenUISizeHint = "third" | "half" | "wide" | "full" | "auto";

export function parseOpenUIMeta(rawLang: string): {
	tone: AccentTone;
	size: OpenUISizeHint;
	cleanLang: string;
} {
	let rest = rawLang;
	let explicitTone: string | undefined;
	let explicitSize: OpenUISizeHint = "auto";

	// Consume up to 2 leading metadata comment lines: // accent: ..., // size: ...
	for (let i = 0; i < 2; i++) {
		const m = rest.match(
			/^\s*(?:\/\/|#)\s*(accent|tone|color|size|span|layout)\s*:\s*([a-z0-9-]+)\s*\r?\n?/i,
		);
		if (!m) break;
		const key = m[1]!.toLowerCase();
		const val = m[2]!.toLowerCase();
		if (key === "accent" || key === "tone" || key === "color") {
			explicitTone = val;
		} else {
			if (val === "third" || val === "sm" || val === "2") explicitSize = "third";
			else if (val === "half" || val === "md" || val === "3") explicitSize = "half";
			else if (val === "wide" || val === "lg" || val === "4") explicitSize = "wide";
			else if (val === "full" || val === "xl" || val === "6") explicitSize = "full";
		}
		rest = rest.slice(m[0].length);
	}

	const cleanLang = rest;
	let tone: AccentTone = "sky";
	if (explicitTone === "blue" || explicitTone === "sky") tone = "sky";
	else if (explicitTone === "green" || explicitTone === "emerald") tone = "emerald";
	else if (explicitTone === "purple" || explicitTone === "violet") tone = "violet";
	else if (explicitTone === "orange" || explicitTone === "amber" || explicitTone === "cream" || explicitTone === "yellow") tone = "amber";
	else if (explicitTone === "pink" || explicitTone === "rose") tone = "rose";
	else if (/\b(?:BarChart|LineChart|AreaChart|PieChart|RadarChart|OverviewCardBlock)\b/.test(cleanLang)) {
		tone = "sky";
	} else if (/\b(?:CheckBoxGroup|SwitchGroup|Steps)\b|"success"/.test(cleanLang)) {
		tone = "emerald";
	} else if (/\b(?:Form|OptionCards|RadioGroup)\b/.test(cleanLang)) {
		tone = "violet";
	} else if (/"warning"|\b(?:Callout)\b/.test(cleanLang)) {
		tone = "amber";
	}
	return { tone, size: explicitSize, cleanLang };
}

export interface OpenUIBlockProps {
	lang: string;
	compact?: boolean;
}

export function OpenUIBlock({ lang, compact }: OpenUIBlockProps) {
	const { conversationId, isStreaming } = useBlockRuntime();
	const sendMessage = useChatStore((s) => s.sendMessage);
	const theme = useSettingsStore((s) => s.settings?.theme);
	const systemPrefersDark = useSystemPrefersDark();
	const [localNotice, setLocalNotice] = useState<string | null>(null);

	const { tone, cleanLang } = useMemo(() => parseOpenUIMeta(lang), [lang]);
	const accent = ACCENT_CARD_STYLES[tone];

	// Harmonious theme polarity:
	// - Dark / OLED app theme -> elevated slate dark surfaces (never stark blinding white strips, never flat black-on-black)
	// - Light app theme -> crisp soft-slate light surfaces with vibrant semantic accents
	const appIsDark = useMemo(() => {
		if (theme === "light") return false;
		if (theme === "dark" || theme === "oled") return true;
		return systemPrefersDark;
	}, [theme, systemPrefersDark]);

	const openUiMode: "light" | "dark" = appIsDark ? "dark" : "light";
	const hostClass = `openui-host-${appIsDark ? "dark" : "light"}-${tone}`;
	const isOled = theme === "oled";

	const darkThemeWithAccent = useMemo(
		() => ({
			...DARK_HARMONIOUS_THEME,
			interactiveAccentDefault: accent.hex,
			textBrand: accent.hex,
		}),
		[accent.hex],
	);
	const lightThemeWithAccent = useMemo(
		() => ({
			...LIGHT_CONTRAST_THEME,
			interactiveAccentDefault: accent.hex,
			textBrand: accent.hex,
		}),
		[accent.hex],
	);

	const handleAction = useCallback(
		(event: ActionEvent) => {
			if (event.type === "open_url") {
				const url = typeof event.params?.url === "string" ? event.params.url : "";
				if (/^https?:\/\//i.test(url)) {
					window.open(url, "_blank", "noopener,noreferrer");
				}
				return;
			}

			const formLines = formatFormStateLines(event.formState);
			const baseMessage = event.humanFriendlyMessage?.trim() || "Submitted";
			const outgoing =
				formLines.length > 0
					? `${baseMessage}\n\n${formLines.join("\n")}`
					: baseMessage;

			if (!conversationId) {
				setLocalNotice(outgoing);
				return;
			}
			void sendMessage(conversationId, outgoing);
		},
		[conversationId, sendMessage],
	);

	const fallback = (
		<pre className="my-3 max-w-full whitespace-pre-wrap break-words rounded-xl border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
			{cleanLang}
		</pre>
	);

	// If the OpenUI snippet already renders its own inner grid/cards, keep the outer host
	// transparent with zero box/bg so cards float cleanly alongside surrounding prose.
	const hasInnerCards =
		/\b(?:SnippetCardBlock|OverviewCardBlock|ContextCardBlock|CompositeCardBlock|VisualCardBlock|SectionBlock)\b/.test(
			cleanLang,
		);

	return (
		<div
			className={cn(
				"openui-host openui-card-shell relative min-w-0 max-w-full overflow-x-hidden transition-colors [overflow-wrap:anywhere]",
				compact ? "my-0 h-full" : "my-2.5",
				appIsDark ? "openui-host-dark" : "openui-host-light",
				hostClass,
				hasInnerCards
					? "bg-transparent p-0"
					: cn(
							"overflow-hidden rounded-xl border p-2.5 sm:p-3",
							appIsDark
								? isOled
									? cn(accent.darkBorder, accent.darkBg, "text-slate-100")
									: cn(accent.darkBorder, accent.darkBg, "text-slate-100")
								: cn(accent.lightBorder, accent.lightBg, "text-slate-900"),
						),
			)}
		>
			{!hasInnerCards ? (
				<div
					aria-hidden="true"
					className={cn(
						"pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r",
						accent.accentBar,
					)}
				/>
			) : null}
			<ThemeProvider
				mode={openUiMode}
				cssSelector={`.${hostClass}`}
				lightTheme={lightThemeWithAccent}
				darkTheme={darkThemeWithAccent}
			>
				<OpenUIErrorBoundary fallback={fallback}>
					<Renderer
						library={openuiChatLibrary}
						response={cleanLang}
						isStreaming={Boolean(isStreaming)}
						onAction={handleAction}
					/>
				</OpenUIErrorBoundary>
			</ThemeProvider>
			{localNotice ? (
				<div className="mt-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground whitespace-pre-wrap">
					{localNotice}
				</div>
			) : null}
		</div>
	);
}
