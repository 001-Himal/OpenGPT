"use client";

import { useEffect, useState } from "react";

/**
 * True when running as an installed PWA: `display-mode: standalone`
 * media query, or iOS Safari's `navigator.standalone`. Live-updates.
 */
export function usePwaStandalone(): boolean {
	const [standalone, setStandalone] = useState(false);

	useEffect(() => {
		const query = window.matchMedia("(display-mode: standalone)");
		const update = () => {
			const navStandalone =
				"standalone" in navigator &&
				(navigator as Navigator & { standalone?: unknown }).standalone ===
					true;
			setStandalone(query.matches || navStandalone);
		};
		update();
		query.addEventListener("change", update);
		return () => query.removeEventListener("change", update);
	}, []);

	return standalone;
}
