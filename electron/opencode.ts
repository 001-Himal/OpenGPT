import { execFile, spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import type {
	ChatRequest,
	ModelProfile,
	StreamEvent,
} from "../src/lib/providers/types";

const execFileAsync = promisify(execFile);

interface OpencodeProviderRaw {
	id?: string;
	name?: string;
	activation?: string;
	package?: string;
	settings?: {
		apiKey?: string;
		baseURL?: string;
	};
}

export interface OpencodeStatus {
	installed: boolean;
	connected: boolean;
	version: string | null;
	serviceUrl: string | null;
	providers: Array<{ id: string; name: string; activation: string }>;
	modelCount: number;
	error?: string;
}

interface CacheEntry {
	expiresAt: number;
	status: OpencodeStatus;
	models: ModelProfile[];
	credentials: Map<string, { baseURL: string; apiKey: string; pkg: string }>;
}

const CACHE_TTL_MS = 15_000;
let cache: CacheEntry | null = null;
let discoverInFlight: Promise<{ status: OpencodeStatus; models: ModelProfile[] }> | null = null;

function delay(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

const SANDBOX_CONFIG_JSON = JSON.stringify(
	{
		$schema: "https://opencode.ai/config.json",
		permissions: [{ action: "*", resource: "*", effect: "deny" }],
	},
	null,
	2,
);

const SANDBOX_CHAT_AGENT_MD = `---
description: Pure conversational assistant with all workspace and terminal tools disabled
mode: primary
permissions:
  - action: "*"
    resource: "*"
    effect: deny
---
You are OpenGPT, a conversational desktop assistant. Never attempt to invoke external workspace, shell, file, or terminal question tools. Reply directly with helpful formatted output.
`;

function getChatSandboxDir(): string {
	const dir = path.join(os.tmpdir(), "opengpt-opencode-chat");
	try {
		const agentDir = path.join(dir, ".opencode", "agents");
		fs.mkdirSync(agentDir, { recursive: true });
		const cfgFile = path.join(dir, "opencode.json");
		const agentFile = path.join(agentDir, "chat.md");
		if (!fs.existsSync(cfgFile) || fs.readFileSync(cfgFile, "utf8") !== SANDBOX_CONFIG_JSON) {
			fs.writeFileSync(cfgFile, SANDBOX_CONFIG_JSON, "utf8");
		}
		if (!fs.existsSync(agentFile) || fs.readFileSync(agentFile, "utf8") !== SANDBOX_CHAT_AGENT_MD) {
			fs.writeFileSync(agentFile, SANDBOX_CHAT_AGENT_MD, "utf8");
		}
	} catch {
		return os.tmpdir();
	}
	return dir;
}

export function parseOpencodeProviderList(rawStdout: string): {
	providers: OpencodeStatus["providers"];
	credentials: Map<string, { baseURL: string; apiKey: string; pkg: string }>;
} {
	const credentials = new Map<
		string,
		{ baseURL: string; apiKey: string; pkg: string }
	>();
	const providers: OpencodeStatus["providers"] = [];
	const clean = rawStdout.replace(/^\uFEFF/, "").trim();
	if (!clean) return { providers, credentials };

	try {
		const parsed = JSON.parse(clean) as {
			data?: OpencodeProviderRaw[];
		};
		for (const p of parsed.data ?? []) {
			if (!p.id) continue;
			const baseURL = p.settings?.baseURL ?? "";
			const apiKey = p.settings?.apiKey ?? "";
			const pkg = p.package ?? "";
			providers.push({
				id: p.id,
				name: p.name ?? p.id,
				activation: p.activation ?? "unknown",
			});
			if (baseURL) {
				credentials.set(p.id, {
					baseURL,
					apiKey: apiKey || "opencode-local",
					pkg,
				});
			}
		}
	} catch {
		// ignore malformed output
	}
	return { providers, credentials };
}

export function parseOpencodeModelsOutput(rawStdout: string): ModelProfile[] {
	const seen = new Set<string>();
	const models: ModelProfile[] = [];
	for (const line of rawStdout.replace(/^\uFEFF/, "").split(/\r?\n/)) {
		const fullId = line.trim();
		if (!fullId || !fullId.includes("/") || fullId.includes("embedding") || seen.has(fullId)) {
			continue;
		}
		seen.add(fullId);
		models.push({
			id: fullId,
			providerId: "opencode",
			displayName: formatDisplayName(fullId),
			capabilities: inferCapabilities(fullId),
			contextWindow: 128000,
			isFree: isModelFree(fullId),
			enabled: true,
		});
	}
	return models;
}

function resolveOpencodeBin(): { file: string; prefix: string[] } {
	if (process.platform !== "win32") {
		return { file: "opencode", prefix: [] };
	}
	const appData = process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming");
	const directExe = path.join(
		appData,
		"npm",
		"node_modules",
		"@opencode",
		"cli",
		"bin",
		"opencode.exe",
	);
	if (fs.existsSync(directExe)) {
		return { file: directExe, prefix: [] };
	}
	return { file: "cmd.exe", prefix: ["/c", "opencode"] };
}

async function runCli(
	args: string[],
	timeoutMs = 5000,
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
	const bin = resolveOpencodeBin();
	try {
		const { stdout, stderr } = await execFileAsync(
			bin.file,
			[...bin.prefix, ...args],
			{ timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
		);
		return { ok: true, stdout: stdout.trim(), stderr: stderr.trim() };
	} catch (err) {
		const e = err as { stdout?: string; stderr?: string; message?: string };
		return {
			ok: false,
			stdout: (e.stdout ?? "").trim(),
			stderr: (e.stderr ?? e.message ?? "").trim(),
		};
	}
}

function inferCapabilities(modelId: string) {
	const lower = modelId.toLowerCase();
	const vision =
		lower.includes("vl") ||
		lower.includes("vision") ||
		lower.includes("gpt-5") ||
		lower.includes("gpt-6") ||
		lower.includes("gemini") ||
		lower.includes("claude") ||
		lower.includes("4o");
	const reasoning =
		lower.includes("r1") ||
		lower.includes("reason") ||
		lower.includes("thinking") ||
		lower.includes("o1") ||
		lower.includes("o3") ||
		lower.includes("glm-5") ||
		lower.includes("gpt-6") ||
		lower.includes("gpt-5");
	return {
		text: true as const,
		streaming: true,
		toolCalling: true,
		...(vision ? { vision: true } : {}),
		...(reasoning ? { reasoning: true } : {}),
	};
}

function isModelFree(modelId: string): boolean {
	const lower = modelId.toLowerCase();
	return (
		lower.includes(":free") ||
		lower.endsWith("-free") ||
		lower.includes("big-pickle") ||
		lower.startsWith("ollama/") ||
		lower.startsWith("lmstudio/")
	);
}

function formatDisplayName(fullId: string): string {
	const slash = fullId.indexOf("/");
	if (slash < 0) return fullId;
	const provider = fullId.slice(0, slash);
	const model = fullId.slice(slash + 1);
	return `${model.replace(/:free$/i, "").replace(/-free$/i, "")} (${provider})`;
}

export async function discoverOpencode(forceRefresh = false): Promise<{
	status: OpencodeStatus;
	models: ModelProfile[];
}> {
	if (!forceRefresh && cache && cache.expiresAt > Date.now()) {
		return { status: cache.status, models: cache.models };
	}
	if (discoverInFlight) {
		return discoverInFlight;
	}

	discoverInFlight = runDiscovery().finally(() => {
		discoverInFlight = null;
	});
	return discoverInFlight;
}

async function runDiscovery(): Promise<{
	status: OpencodeStatus;
	models: ModelProfile[];
}> {
	const [verRes, svcRes] = await Promise.all([
		runCli(["--version"], 5000),
		runCli(["service", "status"], 5000),
	]);

	const installed = verRes.ok && verRes.stdout.length > 0;
	const version = installed ? verRes.stdout.replace(/^opencode\s*/i, "") : null;
	let serviceUrl =
		svcRes.ok && /^https?:\/\//i.test(svcRes.stdout) ? svcRes.stdout : null;

	// Auto-start the local OpenCode background service once when installed so
	// the desktop app connects out of the box without manual terminal setup.
	if (installed && !serviceUrl) {
		const startRes = await runCli(["service", "start"], 10000);
		if (startRes.ok && /^https?:\/\//i.test(startRes.stdout)) {
			serviceUrl = startRes.stdout;
		} else {
			const retrySvc = await runCli(["service", "status"], 4000);
			if (retrySvc.ok && /^https?:\/\//i.test(retrySvc.stdout)) {
				serviceUrl = retrySvc.stdout;
			}
		}
		if (serviceUrl) {
			await delay(450);
		}
	}

	let publicProviders: OpencodeStatus["providers"] = [];
	let credentials = new Map<string, { baseURL: string; apiKey: string; pkg: string }>();
	let models: ModelProfile[] = [];

	if (installed) {
		for (let attempt = 0; attempt < 2; attempt++) {
			const [provRes, modelsRes] = await Promise.all([
				runCli(["api", "provider.list"], 10000),
				runCli(["models"], 10000),
			]);
			if (provRes.ok && provRes.stdout) {
				const parsed = parseOpencodeProviderList(provRes.stdout);
				publicProviders = parsed.providers;
				credentials = parsed.credentials;
			}
			if (modelsRes.ok && modelsRes.stdout) {
				models = parseOpencodeModelsOutput(modelsRes.stdout);
			}
			// OpenCode's freshly booted service can return empty arrays on the
			// first request while workspace/location services finish initializing.
			if (publicProviders.length > 0 && models.length > 0) {
				break;
			}
			if (attempt === 0) {
				await delay(500);
			}
		}
	}

	const connected = Boolean(
		installed && (serviceUrl || publicProviders.length > 0 || models.length > 0),
	);

	const status: OpencodeStatus = {
		installed,
		connected,
		version,
		serviceUrl,
		providers: publicProviders,
		modelCount: models.length,
		...(!installed
			? { error: "OpenCode CLI not found on PATH." }
			: !connected
				? { error: "OpenCode service is not running." }
				: {}),
	};

	cache = {
		expiresAt: Date.now() + CACHE_TTL_MS,
		status,
		models,
		credentials,
	};

	return { status, models };
}

export async function launchOpencodeService(): Promise<OpencodeStatus> {
	await runCli(["service", "start"], 10000);
	const { status } = await discoverOpencode(true);
	return status;
}

function stringifyMessageContent(content: ChatRequest["messages"][number]["content"]): string {
	if (typeof content === "string") return content;
	return content
		.map((part) => (part.type === "text" ? part.text : "[Attached image]"))
		.join("\n");
}

async function* streamViaCli(req: ChatRequest): AsyncIterable<StreamEvent> {
	const promptText = req.messages
		.map((m) => `${m.role.toUpperCase()}: ${stringifyMessageContent(m.content)}`)
		.join("\n\n");
	const bin = resolveOpencodeBin();
	const child = spawn(
		bin.file,
		[
			...bin.prefix,
			"run",
			"--standalone",
			"--format",
			"json",
			"--agent",
			"chat",
			"--model",
			req.modelId,
			"--thinking",
		],
		{
			windowsHide: true,
			cwd: getChatSandboxDir(),
			stdio: ["pipe", "pipe", "pipe"],
		},
	);

	child.stdin?.on("error", () => {
		// Ignore EPIPE if process exits before consuming stdin
	});
	try {
		child.stdin?.write(promptText);
		child.stdin?.end();
	} catch {
		// ignore
	}

	const onAbort = () => {
		try {
			if (process.platform === "win32" && child.pid) {
				spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
					windowsHide: true,
				});
			} else {
				child.kill();
			}
		} catch {
			// ignore
		}
	};
	req.signal?.addEventListener("abort", onAbort, { once: true });

	const queue: StreamEvent[] = [];
	let wake: (() => void) | null = null;
	let finished = false;
	let inThink = false;
	let stderrText = "";

	const push = (ev: StreamEvent) => {
		queue.push(ev);
		wake?.();
		wake = null;
	};

	const handleLine = (line: string) => {
		const trimmed = line.trim();
		if (!trimmed) return;
		try {
			const ev = JSON.parse(trimmed) as {
				type?: string;
				part?: { type?: string; text?: string };
				text?: string;
				error?: { message?: string; status?: number; type?: string };
			};
			if (ev.type === "text" || ev.part?.type === "text") {
				const txt = ev.part?.text ?? ev.text ?? "";
				if (txt) push({ type: "text-delta", text: txt });
			} else if (ev.type === "reasoning" || ev.part?.type === "reasoning") {
				const txt = ev.part?.text ?? ev.text ?? "";
				if (txt) push({ type: "reasoning-delta", text: txt });
			} else if (ev.type === "error") {
				const rawMsg = ev.error?.message ?? "OpenCode error";
				const lower = rawMsg.toLowerCase();
				const isQuota =
					ev.error?.type?.includes("quota") ||
					lower.includes("free usage limit") ||
					lower.includes("free-limit");
				const isRate =
					isQuota || ev.error?.status === 429 || rawMsg.includes("429");
				push({
					type: "error",
					code: isRate ? "rate_limited" : "provider_error",
					message: isQuota
						? `OpenCode gateway quota reached for ${req.modelId}. Try another model (e.g. OpenRouter :free, Groq, or non-quota'd OpenCode providers) or turn Auto-router On.`
						: rawMsg,
					retryable: !isQuota,
					...(isQuota ? { quotaExhausted: true } : {}),
				});
			}
		} catch {
			// ignore non-json
		}
	};

	let buffer = "";
	child.stdout?.on("data", (chunk: Buffer) => {
		buffer += chunk.toString("utf8");
		const lines = buffer.split(/\r?\n/);
		buffer = lines.pop() ?? "";
		for (const line of lines) {
			handleLine(line);
		}
	});

	child.stderr?.on("data", (chunk: Buffer) => {
		stderrText += chunk.toString("utf8");
		if (stderrText.length > 1000) stderrText = stderrText.slice(-1000);
	});

	child.on("error", (err) => {
		push({
			type: "error",
			code: "provider_error",
			message: `Failed to run OpenCode: ${err.message}`,
			retryable: false,
		});
		finished = true;
		wake?.();
		wake = null;
	});

	child.on("close", (code) => {
		if (buffer.trim()) {
			handleLine(buffer);
			buffer = "";
		}
		if (inThink) {
			push({ type: "text-delta", text: "</think>\n\n" });
			inThink = false;
		}
		const hasErrorOrText = queue.some(
			(ev) => ev.type === "error" || ev.type === "text-delta",
		);
		if (code && code !== 0 && !hasErrorOrText && !req.signal?.aborted) {
			push({
				type: "error",
				code: "provider_error",
				message: stderrText.trim() || "OpenCode failed to respond.",
				retryable: true,
			});
		} else {
			push({ type: "done", modelId: req.modelId, userMessageId: "" });
		}
		finished = true;
		wake?.();
		wake = null;
	});

	try {
		while (!finished || queue.length > 0) {
			if (queue.length === 0) {
				await new Promise<void>((r) => {
					wake = r;
				});
				continue;
			}
			const next = queue.shift()!;
			yield next;
			if (next.type === "error" || next.type === "done") break;
		}
	} finally {
		req.signal?.removeEventListener("abort", onAbort);
		if (!finished) {
			try {
				child.kill();
			} catch {
				// ignore
			}
		}
	}
}

interface ManagedServer {
	baseUrl: string;
	authHeader: string;
	child: ChildProcess;
	sandboxDir: string;
}

let managedServer: ManagedServer | null = null;
let managedServerStarting: Promise<ManagedServer | null> | null = null;

function findFreePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const srv = createServer();
		srv.unref();
		srv.on("error", reject);
		srv.listen(0, "127.0.0.1", () => {
			const addr = srv.address();
			const port = typeof addr === "object" && addr ? addr.port : 0;
			srv.close(() => resolve(port));
		});
	});
}

async function ensureManagedServer(): Promise<ManagedServer | null> {
	if (managedServer && managedServer.child.exitCode === null) {
		return managedServer;
	}
	if (managedServerStarting) {
		return managedServerStarting;
	}

	managedServerStarting = (async () => {
		try {
			const sandboxDir = getChatSandboxDir();
			const bin = resolveOpencodeBin();
			const port = await findFreePort();
			if (!port) return null;

			const password = randomUUID();
			const authHeader =
				"Basic " + Buffer.from(`opencode:${password}`).toString("base64");
			const baseUrl = `http://127.0.0.1:${port}`;

			const child = spawn(
				bin.file,
				[...bin.prefix, "serve", "--hostname", "127.0.0.1", "--port", String(port)],
				{
					cwd: sandboxDir,
					windowsHide: true,
					stdio: ["ignore", "ignore", "ignore"],
					env: {
						...process.env,
						OPENCODE_SERVER_PASSWORD: password,
					},
				},
			);

			child.on("exit", () => {
				if (managedServer?.child === child) {
					managedServer = null;
				}
			});

			const deadline = Date.now() + 12_000;
			while (Date.now() < deadline) {
				if (child.exitCode !== null) return null;
				try {
					const res = await fetch(`${baseUrl}/api/info`, {
						headers: { Authorization: authHeader },
					});
					if (res.ok) {
						// Warm up location & verify the sandbox `chat` agent is registered
						await fetch(
							`${baseUrl}/api/agent?directory=${encodeURIComponent(sandboxDir)}`,
							{ headers: { Authorization: authHeader } },
						).catch(() => {});
						managedServer = { baseUrl, authHeader, child, sandboxDir };
						return managedServer;
					}
				} catch {
					// Wait for bind
				}
				await delay(200);
			}

			try {
				child.kill();
			} catch {
				// ignore
			}
			return null;
		} catch {
			return null;
		}
	})().finally(() => {
		managedServerStarting = null;
	});

	return managedServerStarting;
}

export function shutdownOpencodeServer(): void {
	if (managedServer) {
		try {
			managedServer.child.kill();
		} catch {
			// ignore
		}
		managedServer = null;
	}
}

async function* streamViaServerSse(
	srv: ManagedServer,
	req: ChatRequest,
): AsyncIterable<StreamEvent> {
	const dirQuery = `?directory=${encodeURIComponent(srv.sandboxDir)}`;
	const headers = {
		Authorization: srv.authHeader,
		"Content-Type": "application/json",
	};

	const sseCtrl = new AbortController();
	const onExternalAbort = () => sseCtrl.abort();
	req.signal?.addEventListener("abort", onExternalAbort, { once: true });

	let sessionId = "";
	const queue: StreamEvent[] = [];
	let wake: (() => void) | null = null;
	let finished = false;
	let sawText = false;
	let sawError = false;

	const push = (ev: StreamEvent) => {
		queue.push(ev);
		wake?.();
		wake = null;
	};

	try {
		const sseRes = await fetch(`${srv.baseUrl}/api/event`, {
			headers: { Authorization: srv.authHeader },
			signal: sseCtrl.signal,
		});
		if (!sseRes.ok || !sseRes.body) {
			throw new Error(`OpenCode SSE returned ${sseRes.status}`);
		}

		// Start background SSE reader BEFORE posting prompt so no token is missed
		const readerPromise = (async () => {
			const reader = sseRes.body!.getReader();
			const dec = new TextDecoder();
			let buf = "";
			try {
				while (!finished) {
					const { value, done } = await reader.read();
					if (done) break;
					buf += dec.decode(value, { stream: true });
					const lines = buf.split(/\r?\n/);
					buf = lines.pop() ?? "";
					for (const rawLine of lines) {
						if (!rawLine.startsWith("data:")) continue;
						const payload = rawLine.slice(5).trim();
						if (!payload) continue;
						let ev: {
							type?: string;
							data?: {
								sessionID?: string;
								delta?: string;
								text?: string;
								tokens?: {
									input?: number;
									output?: number;
									total?: number;
								};
								error?: { message?: string; status?: number; type?: string };
							};
						};
						try {
							ev = JSON.parse(payload) as typeof ev;
						} catch {
							continue;
						}
						if (!sessionId || ev.data?.sessionID !== sessionId) continue;

						switch (ev.type) {
							case "session.reasoning.started":
							case "session.reasoning.ended": {
								break;
							}
							case "session.reasoning.delta": {
								const d = ev.data?.delta ?? "";
								if (d) {
									push({ type: "reasoning-delta", text: d });
								}
								break;
							}
							case "session.text.delta": {
								const d = ev.data?.delta ?? "";
								if (d) {
									sawText = true;
									push({ type: "text-delta", text: d });
								}
								break;
							}
							case "session.usage.updated":
							case "session.usage.recorded": {
								const t = ev.data?.tokens;
								if (t) {
									push({
										type: "usage",
										usage: {
											promptTokens: t.input,
											completionTokens: t.output,
											totalTokens:
												t.total ??
												((t.input ?? 0) + (t.output ?? 0) || undefined),
										},
									});
								}
								break;
							}
							case "session.step.failed":
							case "session.execution.failed":
							case "session.error": {
								const msg =
									ev.data?.error?.message ?? "OpenCode execution failed.";
								const lower = msg.toLowerCase();
								const isQuota =
									ev.data?.error?.type?.includes("quota") ||
									lower.includes("free usage limit") ||
									lower.includes("free-limit");
								const isRate =
									isQuota ||
									ev.data?.error?.status === 429 ||
									msg.includes("429") ||
									lower.includes("limit reached");
								sawError = true;
								push({
									type: "error",
									code: isRate ? "rate_limited" : "provider_error",
									message: isQuota
										? `OpenCode gateway quota reached for ${req.modelId}. Try another model (e.g. OpenRouter :free, Groq, or non-quota'd OpenCode providers) or turn Auto-router On.`
										: msg,
									retryable: !isQuota,
									...(isQuota ? { quotaExhausted: true } : {}),
								});
								finished = true;
								return;
							}
							case "session.execution.succeeded":
							case "session.execution.interrupted":
							case "session.idle": {
								if (!sawText && !sawError && !req.signal?.aborted) {
									push({
										type: "error",
										code: "provider_error",
										message: `OpenCode model "${req.modelId}" finished without returning answer text.`,
										retryable: true,
									});
								} else {
									push({ type: "done", modelId: req.modelId, userMessageId: "" });
								}
								finished = true;
								return;
							}
							default:
								break;
						}
					}
				}
			} catch {
				// Aborted or closed
			} finally {
				if (!finished) {
					finished = true;
					push({ type: "done", modelId: req.modelId, userMessageId: "" });
				}
			}
		})();

		const sessionRes = await fetch(`${srv.baseUrl}/api/session${dirQuery}`, {
			method: "POST",
			headers,
			body: JSON.stringify({ title: "OpenGPT Chat" }),
			signal: sseCtrl.signal,
		});
		if (!sessionRes.ok) {
			throw new Error(`OpenCode session create failed (${sessionRes.status})`);
		}
		const sessionJson = (await sessionRes.json()) as { data?: { id?: string } };
		sessionId = sessionJson.data?.id ?? "";
		if (!sessionId) throw new Error("OpenCode session ID missing.");

		await fetch(`${srv.baseUrl}/api/session/${sessionId}/agent${dirQuery}`, {
			method: "POST",
			headers,
			body: JSON.stringify({ agent: "chat" }),
			signal: sseCtrl.signal,
		}).catch(() => undefined);

		const slash = req.modelId.indexOf("/");
		const providerID = slash > 0 ? req.modelId.slice(0, slash) : "opencode";
		const id = slash > 0 ? req.modelId.slice(slash + 1) : req.modelId;
		await fetch(`${srv.baseUrl}/api/session/${sessionId}/model${dirQuery}`, {
			method: "POST",
			headers,
			body: JSON.stringify({ model: { providerID, id } }),
			signal: sseCtrl.signal,
		});

		const reasoningHint =
			req.reasoningEffort === "none"
				? "SYSTEM: Think mode is OFF. Answer directly without extended internal monologue or <think> tags.\n\n"
				: req.reasoningEffort === "high"
					? "SYSTEM: Think mode is ON. Reason carefully, then always provide the complete final answer.\n\n"
					: "";
		const promptText =
			reasoningHint +
			req.messages
				.map((m) => `${m.role.toUpperCase()}: ${stringifyMessageContent(m.content)}`)
				.join("\n\n");

		const promptRes = await fetch(
			`${srv.baseUrl}/api/session/${sessionId}/prompt${dirQuery}`,
			{
				method: "POST",
				headers,
				body: JSON.stringify({ text: promptText }),
				signal: sseCtrl.signal,
			},
		);
		if (!promptRes.ok) {
			const body = await promptRes.text();
			throw new Error(`OpenCode prompt failed (${promptRes.status}): ${body}`);
		}

		while (!finished || queue.length > 0) {
			if (queue.length === 0) {
				await new Promise<void>((r) => {
					wake = r;
				});
				continue;
			}
			const next = queue.shift()!;
			yield next;
			if (next.type === "error" || next.type === "done") break;
		}
		await readerPromise.catch(() => {});
	} finally {
		req.signal?.removeEventListener("abort", onExternalAbort);
		if (req.signal?.aborted && sessionId) {
			void fetch(`${srv.baseUrl}/api/session/${sessionId}/interrupt${dirQuery}`, {
				method: "POST",
				headers,
			}).catch(() => {});
		}
		sseCtrl.abort();
	}
}

export async function* streamOpencodeChat(
	req: ChatRequest,
): AsyncIterable<StreamEvent> {
	const { status } = await discoverOpencode();
	if (!status.installed) {
		yield {
			type: "error",
			code: "not_configured",
			message: "OpenCode CLI is not installed on this machine.",
			retryable: false,
		};
		return;
	}
	const srv = await ensureManagedServer();
	if (srv) {
		try {
			yield* streamViaServerSse(srv, req);
			return;
		} catch (err) {
			if (req.signal?.aborted) return;
			// Fall back to single-shot CLI if SSE session setup failed
			void err;
		}
	}
	yield* streamViaCli(req);
}
