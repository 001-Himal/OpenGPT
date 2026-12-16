import { spawn } from "node:child_process";
import { buildSync } from "esbuild";
import electronPath from "electron";

function buildElectron() {
	buildSync({
		entryPoints: ["electron/main.ts"],
		bundle: true,
		platform: "node",
		format: "cjs",
		external: ["electron"],
		outfile: "dist-electron/main.cjs",
	});
	buildSync({
		entryPoints: ["electron/preload.ts"],
		bundle: true,
		platform: "node",
		format: "cjs",
		external: ["electron"],
		outfile: "dist-electron/preload.cjs",
	});
}

async function waitForVite(url) {
	for (let i = 0; i < 60; i++) {
		try {
			const res = await fetch(url);
			if (res.ok) return;
		} catch {
			// wait
		}
		await new Promise((r) => setTimeout(r, 400));
	}
	throw new Error("Vite dev server did not start in time");
}

const viteUrl = "http://localhost:5173";
const isWin = process.platform === "win32";
const viteProc = spawn(
	isWin ? "cmd.exe" : "npx",
	isWin ? ["/c", "npx", "vite", "--port", "5173", "--strictPort"] : ["vite", "--port", "5173", "--strictPort"],
	{ stdio: "inherit", windowsHide: true },
);

try {
	await waitForVite(viteUrl);
	buildElectron();
	const elecEnv = { ...process.env, VITE_DEV_SERVER_URL: viteUrl };
	delete elecEnv.ELECTRON_RUN_AS_NODE;
	const elecProc = spawn(String(electronPath), ["."], {
		stdio: "inherit",
		env: elecEnv,
	});
	elecProc.on("exit", (code) => {
		viteProc.kill();
		process.exit(code ?? 0);
	});
} catch (err) {
	console.error(err);
	viteProc.kill();
	process.exit(1);
}
