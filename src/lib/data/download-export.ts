import { getDesktopApi } from "../desktop";

export function downloadBlob(blob: Blob, filename: string): void {
	const url = URL.createObjectURL(blob);
	try {
		const a = document.createElement("a");
		a.href = url;
		a.download = filename;
		document.body.appendChild(a);
		a.click();
		a.remove();
	} finally {
		URL.revokeObjectURL(url);
	}
}

export async function exportMyData(): Promise<boolean> {
	try {
		const data = await getDesktopApi().exportAll();
		const json = JSON.stringify(data, null, 2);
		downloadBlob(
			new Blob([json], { type: "application/json" }),
			"opengpt-export.json",
		);
		return true;
	} catch {
		return false;
	}
}
