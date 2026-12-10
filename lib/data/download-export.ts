/**
 * Shared "Export my data" action (Task 10): fetch the caller's export
 * bundle from /api/data/export and download it as himal-export.json.
 * Returns false on any failure (non-OK response or network error) so
 * callers can show an error / hide the action. Browser-only.
 */
export async function exportMyData(): Promise<boolean> {
	try {
		const res = await fetch("/api/data/export", {
			method: "GET",
			credentials: "same-origin",
			headers: { accept: "application/json" },
		});
		if (!res.ok) return false;
		const blob = await res.blob();
		downloadBlob(blob, "himal-export.json");
		return true;
	} catch {
		return false;
	}
}

/** Trigger a browser download for an in-memory blob. */
export function downloadBlob(blob: Blob, filename: string): void {
	const url = URL.createObjectURL(blob);
	try {
		const anchor = document.createElement("a");
		anchor.href = url;
		anchor.download = filename;
		document.body.appendChild(anchor);
		anchor.click();
		anchor.remove();
	} finally {
		URL.revokeObjectURL(url);
	}
}
