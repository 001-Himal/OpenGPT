"use client";

import { useEffect, useState, type RefObject } from "react";

import { cn } from "@/lib/utils";

export interface TimelineItem {
	id: string;
	role: "user" | "assistant" | "system" | "tool";
	preview: string;
}

export interface ScrollTimelineProps {
	containerRef: RefObject<HTMLDivElement | null>;
	items: TimelineItem[];
}

/**
 * ChatGPT-style right-edge Scroll Timeline / Message Navigator:
 * displays subtle horizontal tick marks aligned with turns and expands
 * into a hover outline card for 1-click jumping across long threads.
 */
export function ScrollTimeline({ containerRef, items }: ScrollTimelineProps) {
	const [activeId, setActiveId] = useState<string | null>(
		items[items.length - 1]?.id ?? null,
	);
	const [hovered, setHovered] = useState(false);

	// Track only user turns if there are many messages; keep all turns for short threads
	const userItems = items.filter((i) => i.role === "user");
	const navItems = userItems.length >= 2 ? userItems : items;

	useEffect(() => {
		const el = containerRef.current;
		if (!el || navItems.length === 0) return;

		let raf = 0;
		const updateActive = () => {
			raf = 0;
			const rect = el.getBoundingClientRect();
			const targetY = rect.top + Math.min(180, rect.height * 0.35);
			let bestId = navItems[0]!.id;
			let bestDist = Number.POSITIVE_INFINITY;

			for (const item of navItems) {
				const node = document.getElementById(`msg-${item.id}`);
				if (!node) continue;
				const top = node.getBoundingClientRect().top;
				const dist = Math.abs(top - targetY);
				if (top <= targetY + 40 && dist < bestDist) {
					bestDist = dist;
					bestId = item.id;
				}
			}
			setActiveId(bestId);
		};

		const onScroll = () => {
			if (!raf) raf = window.requestAnimationFrame(updateActive);
		};
		updateActive();
		el.addEventListener("scroll", onScroll, { passive: true });
		return () => {
			if (raf) window.cancelAnimationFrame(raf);
			el.removeEventListener("scroll", onScroll);
		};
	}, [containerRef, navItems]);

	if (navItems.length < 2) return null;

	const visibleTicks = navItems.slice(-28);

	const jumpTo = (id: string) => {
		setActiveId(id);
		const node = document.getElementById(`msg-${id}`);
		node?.scrollIntoView({ behavior: "smooth", block: "start" });
	};

	return (
		<div
			data-testid="scroll-timeline"
			onMouseEnter={() => setHovered(true)}
			onMouseLeave={() => setHovered(false)}
			className="pointer-events-auto absolute right-3 top-1/2 z-20 hidden -translate-y-1/2 sm:flex items-center"
		>
			{hovered ? (
				<div className="mr-2 max-h-[60dvh] w-64 overflow-y-auto rounded-2xl border border-[var(--popover-border)] bg-[var(--surface-popover)]/95 p-1.5 shadow-2xl backdrop-blur-md">
					<p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
						Conversation Timeline
					</p>
					<ul className="space-y-0.5">
						{navItems.map((item, idx) => {
							const isActive = item.id === activeId;
							return (
								<li key={item.id}>
									<button
										type="button"
										onClick={() => jumpTo(item.id)}
										className={cn(
											"flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors",
											isActive
												? "bg-[var(--sidebar-active)] font-medium text-foreground"
												: "text-muted-foreground hover:bg-[var(--sidebar-hover)] hover:text-foreground",
										)}
									>
										<span className="shrink-0 font-mono text-[10px] opacity-60">
											{idx + 1}.
										</span>
										<span className="min-w-0 flex-1 truncate">
											{item.preview || "Message"}
										</span>
									</button>
								</li>
							);
						})}
					</ul>
				</div>
			) : null}

			<nav
				aria-label="Conversation scroll timeline"
				className="flex flex-col items-end gap-1.5 rounded-full py-2 pl-2 pr-0.5"
			>
				{visibleTicks.map((item) => {
					const isActive = item.id === activeId;
					return (
						<button
							key={item.id}
							type="button"
							title={item.preview}
							aria-label={`Jump to: ${item.preview}`}
							onClick={() => jumpTo(item.id)}
							className="group flex h-2 items-center justify-end focus:outline-none"
						>
							<span
								className={cn(
									"block rounded-full transition-all duration-150",
									isActive
										? "h-[3px] w-5 bg-foreground"
										: "h-[2px] w-2.5 bg-muted-foreground/45 group-hover:w-4 group-hover:bg-foreground/80",
								)}
							/>
						</button>
					);
				})}
			</nav>
		</div>
	);
}
