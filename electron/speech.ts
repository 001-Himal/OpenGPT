import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";

export interface SpeechVoiceInfo {
	id: string;
	label: string;
	gender: string;
	accent: string;
}

export interface SpeechStatusResponse {
	workerReady: boolean;
	whisper: {
		available: boolean;
		handyDir: string | null;
		modelPath: string | null;
		modelName: string | null;
		loaded: boolean;
		error: string | null;
	};
	tts: {
		available: boolean;
		modelPath: string | null;
		voicesPath: string | null;
		loaded: boolean;
		error: string | null;
	};
	voices: SpeechVoiceInfo[];
	error?: string;
}

interface PendingReq {
	resolve: (val: unknown) => void;
	reject: (err: Error) => void;
	timer: ReturnType<typeof setTimeout>;
}

let speechDataDir = "";
let workerProc: ChildProcessWithoutNullStreams | null = null;
let stdoutBuffer = "";
let lastStderr = "";
const pending = new Map<string, PendingReq>();

export function initSpeechManager(dataDir: string): void {
	speechDataDir = dataDir;
}

function resolveWorkerPaths(): {
	pythonPath: string;
	workerPath: string;
	modelsDir: string;
} {
	const appDataSpeech = join(app.getPath("appData"), "himal-ai", "speech");
	const dataSpeech = speechDataDir ? join(speechDataDir, "speech") : appDataSpeech;

	const venvCandidates = [
		join(dataSpeech, "venv", "Scripts", "python.exe"),
		join(appDataSpeech, "venv", "Scripts", "python.exe"),
	];
	const pythonPath = venvCandidates.find((p) => existsSync(p)) ?? "python";

	const modelsCandidates = [
		join(dataSpeech, "models"),
		join(appDataSpeech, "models"),
	];
	const modelsDir =
		modelsCandidates.find((p) => existsSync(join(p, "voices-v1.0.bin"))) ??
		modelsCandidates[0];

	const workerCandidates = [
		join(__dirname, "speech_worker.py"),
		join(process.cwd(), "electron", "speech_worker.py"),
		join(process.cwd(), "dist-electron", "speech_worker.py"),
	];
	const workerPath = workerCandidates.find((p) => existsSync(p)) ?? workerCandidates[0];

	return { pythonPath, workerPath, modelsDir };
}

function rejectAllPending(reason: string): void {
	for (const [id, entry] of pending) {
		clearTimeout(entry.timer);
		entry.reject(new Error(reason));
		pending.delete(id);
	}
}

function ensureWorker(): ChildProcessWithoutNullStreams {
	if (workerProc && !workerProc.killed && workerProc.exitCode === null) {
		return workerProc;
	}

	const { pythonPath, workerPath, modelsDir } = resolveWorkerPaths();
	if (!existsSync(workerPath)) {
		throw new Error(`Speech worker script not found at ${workerPath}`);
	}

	stdoutBuffer = "";
	lastStderr = "";

	const proc = spawn(pythonPath, ["-u", workerPath], {
		stdio: ["pipe", "pipe", "pipe"],
		windowsHide: true,
		env: {
			...process.env,
			PYTHONUTF8: "1",
			OPENGPT_SPEECH_MODELS_DIR: modelsDir,
		},
	});

	proc.stdout.setEncoding("utf8");
	proc.stdout.on("data", (chunk: string) => {
		stdoutBuffer += chunk;
		let nlIdx = stdoutBuffer.indexOf("\n");
		while (nlIdx !== -1) {
			const line = stdoutBuffer.slice(0, nlIdx).trim();
			stdoutBuffer = stdoutBuffer.slice(nlIdx + 1);
			if (line) {
				try {
					const msg = JSON.parse(line) as {
						id?: string;
						ok?: boolean;
						result?: unknown;
						error?: string;
					};
					if (msg.id && pending.has(msg.id)) {
						const entry = pending.get(msg.id)!;
						pending.delete(msg.id);
						clearTimeout(entry.timer);
						if (msg.ok) {
							entry.resolve(msg.result);
						} else {
							entry.reject(new Error(msg.error || "Speech worker error"));
						}
					}
				} catch {
					// Ignore malformed non-JSON lines
				}
			}
			nlIdx = stdoutBuffer.indexOf("\n");
		}
	});

	proc.stderr.setEncoding("utf8");
	proc.stderr.on("data", (chunk: string) => {
		lastStderr = (lastStderr + chunk).slice(-2000);
	});

	proc.on("exit", (code) => {
		if (workerProc === proc) {
			workerProc = null;
		}
		rejectAllPending(
			`Speech worker exited (code ${code ?? "null"})${lastStderr ? `: ${lastStderr.trim().slice(-240)}` : ""}`,
		);
	});

	proc.on("error", (err) => {
		if (workerProc === proc) {
			workerProc = null;
		}
		rejectAllPending(`Speech worker failed to start: ${err.message}`);
	});

	workerProc = proc;
	return proc;
}

function sendWorkerRequest<T>(
	payload: Record<string, unknown>,
	timeoutMs = 60_000,
): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		let proc: ChildProcessWithoutNullStreams;
		try {
			proc = ensureWorker();
		} catch (err) {
			reject(err instanceof Error ? err : new Error(String(err)));
			return;
		}

		const id = randomUUID();
		const timer = setTimeout(() => {
			if (pending.has(id)) {
				pending.delete(id);
				reject(new Error("Speech operation timed out"));
			}
		}, timeoutMs);

		pending.set(id, {
			resolve: resolve as (val: unknown) => void,
			reject,
			timer,
		});

		try {
			proc.stdin.write(`${JSON.stringify({ id, ...payload })}\n`);
		} catch (err) {
			clearTimeout(timer);
			pending.delete(id);
			reject(err instanceof Error ? err : new Error(String(err)));
		}
	});
}

export async function getSpeechStatus(): Promise<SpeechStatusResponse> {
	try {
		const res = await sendWorkerRequest<Omit<SpeechStatusResponse, "workerReady">>(
			{ op: "status" },
			20_000,
		);
		return { workerReady: true, ...res };
	} catch (err) {
		return {
			workerReady: false,
			whisper: {
				available: false,
				handyDir: null,
				modelPath: null,
				modelName: null,
				loaded: false,
				error: err instanceof Error ? err.message : String(err),
			},
			tts: {
				available: false,
				modelPath: null,
				voicesPath: null,
				loaded: false,
				error: err instanceof Error ? err.message : String(err),
			},
			voices: [],
			error: err instanceof Error ? err.message : String(err),
		};
	}
}

export async function transcribeSpeech(payload: {
	pcmFloat32Base64?: string;
	wavBase64?: string;
}): Promise<{ text: string; durationMs: number }> {
	return sendWorkerRequest<{ text: string; durationMs: number }>(
		{ op: "transcribe", ...payload },
		120_000,
	);
}

export async function synthesizeSpeech(payload: {
	text: string;
	voice?: string;
	speed?: number;
}): Promise<{
	wavBase64: string;
	sampleRate: number;
	durationSec: number;
	voice: string;
}> {
	return sendWorkerRequest(
		{ op: "tts", ...payload },
		60_000,
	);
}

export async function prewarmSpeech(): Promise<void> {
	try {
		await sendWorkerRequest({ op: "prewarm" }, 45_000);
	} catch {
		// Prewarm is best-effort
	}
}

export function shutdownSpeechWorker(): void {
	rejectAllPending("App shutting down");
	if (workerProc && !workerProc.killed) {
		try {
			workerProc.stdin.end();
			workerProc.kill();
		} catch {
			// ignore
		}
	}
	workerProc = null;
}
