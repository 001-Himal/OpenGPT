"use client";

import { useEffect, useState } from "react";

export type ViewportMode = "mobile" | "tablet" | "desktop";

const MOBILE_QUERY = "(max-width: 639px)";
const TABLET_QUERY = "(min-width: 640px) and (max-width: 1023px)";
const DESKTOP_QUERY = "(min-width: 1024px)";

function computeMode(): ViewportMode {
	if (typeof window === "undefined") return "desktop";
	if (window.matchMedia(MOBILE_QUERY).matches) return "mobile";
	if (window.matchMedia(TABLET_QUERY).matches) return "tablet";
	if (window.matchMedia(DESKTOP_QUERY).matches) return "desktop";
	return "desktop";
}

/**
 * Locked breakpoints (Task 7 brief / globals): <640 mobile, 640–1023
 * tablet, ≥1024 desktop. Live-updates on resize via matchMedia listeners.
 * Initial state is "desktop" (SSR-safe), corrected on mount.
 */
export function useViewportMode(): ViewportMode {
	const [mode, setMode] = useState<ViewportMode>("desktop");

	useEffect(() => {
		const queries = [
			window.matchMedia(MOBILE_QUERY),
			window.matchMedia(TABLET_QUERY),
			window.matchMedia(DESKTOP_QUERY),
		];
		const update = () => setMode(computeMode());
		update();
		for (const query of queries) {
			query.addEventListener("change", update);
		}
		return () => {
			for (const query of queries) {
				query.removeEventListener("change", update);
			}
		};
	}, []);

	return mode;
}
