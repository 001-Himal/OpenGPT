import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import { promisify } from "node:util";
import type { AssistantPrefs } from "../src/lib/assistant-prefs";

const execFileAsync = promisify(execFile);

function resolvePythonExecutable(): { cmd: string; prefix: string[] } | null {
	const appData = process.env.APPDATA ?? "";
	if (appData) {
		const localVenv = join(appData, "himal-ai", "speech", "venv", "Scripts", "python.exe");
		if (existsSync(localVenv)) {
			return { cmd: localVenv, prefix: [] };
		}
	}
	return { cmd: process.platform === "win32" ? "python" : "python3", prefix: [] };
}
import type { ToolDefinition } from "../src/lib/providers/types";
import type { LocalDatabase } from "./db";
import {
	crawlExaMcp,
	decodeHtmlEntities,
	searchWebImagesLocal,
	searchWebLocal,
} from "./search";

export const DESKTOP_TOOLS: ToolDefinition[] = [
	{
		type: "function",
		function: {
			name: "web_search",
			description:
				"Search the live web for current facts, documentation, tutorials, syllabuses, or news.",
			parameters: {
				type: "object",
				properties: {
					query: {
						type: "string",
						description: "Clear search query",
					},
				},
				required: ["query"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "search_images",
			description:
				"Search real, attributed web reference images (Wikimedia Commons & Openverse) for diagrams, landmarks, architecture, science, hardware, or visual inspiration. Returns image URLs, thumbnails, source links, and license attribution.",
			parameters: {
				type: "object",
				properties: {
					query: {
						type: "string",
						description: "Descriptive image search query",
					},
					limit: {
						type: "number",
						description: "Max images to return (1–6, default 4)",
					},
				},
				required: ["query"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "fetch_webpage",
			description:
				"Fetch and read clean plain text from a public http/https webpage URL returned by search or given by the user.",
			parameters: {
				type: "object",
				properties: {
					url: {
						type: "string",
						description: "Public HTTP or HTTPS URL to fetch",
					},
				},
				required: ["url"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "calculate",
			description:
				"Evaluate arithmetic, modular arithmetic (%), powers (** or ^), or math expressions (sqrt, abs, pow, gcd, mod, floor, ceil, round, sin, cos, log) accurately.",
			parameters: {
				type: "object",
				properties: {
					expression: {
						type: "string",
						description:
							"Math expression, e.g. '(2*35*2 + 3*21*1 + 2*15*1) % 105' or 'gcd(48, 18)'",
					},
				},
				required: ["expression"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "run_code",
			description:
				"Execute safe sandboxed JavaScript in an isolated VM (no network/filesystem access, 2s limit) to run algorithms, discrete math loops, combinatorics, truth tables, CSV/array stats, or verify code outputs.",
			parameters: {
				type: "object",
				properties: {
					code: {
						type: "string",
						description: "JavaScript snippet using console.log(...) or returning a final value",
					},
				},
				required: ["code"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "run_python",
			description:
				"Execute Python code locally in an isolated temp directory with a strict 4-second timeout and stripped secrets (no API keys). Great for math, number theory, stats, or Python snippet verification.",
			parameters: {
				type: "object",
				properties: {
					code: {
						type: "string",
						description: "Python 3 snippet using print(...) for output",
					},
				},
				required: ["code"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "search_documents",
			description:
				"Search all uploaded project documents, attached PDFs/DOCX/notes, and saved memories using local full-text RAG.",
			parameters: {
				type: "object",
				properties: {
					query: { type: "string", description: "Keywords or topic to look up" },
					projectOnly: {
						type: "boolean",
						description: "Restrict search to the current project's uploaded files",
					},
				},
				required: ["query"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "search_memories",
			description:
				"Search persistent user memories and earlier chat history to recall past conversations, preferences, or facts.",
			parameters: {
				type: "object",
				properties: {
					query: { type: "string", description: "Topic or keyword to recall" },
				},
				required: ["query"],
			},
		},
	},
	{
		type: "function",
		function: {
			name: "save_memory",
			description:
				"Save or update an entry in the user's Second Brain (identity, DOB, location, spoken languages/patterns, food, likes/dislikes, nested projects like projects/software or projects/life, current focus, or dated decisions with automatic contradiction replacement).",
			parameters: {
				type: "object",
				properties: {
					subject: { type: "string", description: "Short topic title" },
					content: { type: "string", description: "Concise fact, preference, or decision to store" },
					categoryPath: {
						type: "string",
						description:
							"Nested category path, e.g. 'identity', 'language', 'preferences/likes', 'preferences/dislikes', 'food', 'projects/software', 'projects/life', 'projects/hardware', 'focus', 'decisions'",
					},
					topicKey: {
						type: "string",
						description:
							"Stable topic identifier so conflicting updates automatically supersede older entries (e.g. 'decisions.backend', 'food.favorite')",
					},
					entryType: {
						type: "string",
						enum: ["fact", "preference", "like", "dislike", "decision", "focus", "pattern"],
					},
					layer: {
						type: "string",
						enum: ["profile", "episodic", "knowledge", "project"],
					},
				},
				required: ["subject", "content"],
			},
		},
	},
];

export function getEnabledDesktopTools(
	prefs: AssistantPrefs,
	allowCrossChatRecall = false,
): ToolDefinition[] {
	return DESKTOP_TOOLS.filter((tool) => {
		const name = tool.function.name;
		if (name === "web_search" || name === "fetch_webpage") return prefs.webSearchEnabled;
		if (name === "search_images") return prefs.imageSearchEnabled;
		if (name === "calculate" || name === "run_code" || name === "run_python") return prefs.codeToolsEnabled;
		if (name === "search_memories") return prefs.memoryEnabled && allowCrossChatRecall;
		if (name === "save_memory") return prefs.memoryEnabled;
		return true;
	});
}

function isPrivateHost(hostname: string): boolean {
	const h = hostname.toLowerCase();
	if (
		h === "localhost" ||
		h === "127.0.0.1" ||
		h === "::1" ||
		h === "0.0.0.0" ||
		h.endsWith(".local")
	) {
		return true;
	}
	if (/^(10\.|192\.168\.|169\.254\.|127\.)/.test(h)) return true;
	const m = h.match(/^172\.(\d+)\./);
	if (m) {
		const octet = Number(m[1]);
		if (octet >= 16 && octet <= 31) return true;
	}
	return false;
}

/** Strict recursive-descent math expression evaluator (no eval / no Function). */
export function evaluateMathExpression(expr: string): number {
	const clean = expr.replace(/\^/g, "**").trim();
	const tokens: string[] = [];
	let i = 0;
	while (i < clean.length) {
		const ch = clean[i]!;
		if (/\s/.test(ch)) {
			i++;
			continue;
		}
		if (clean.slice(i, i + 2) === "**") {
			tokens.push("**");
			i += 2;
			continue;
		}
		if ("+-*/%(),".includes(ch)) {
			tokens.push(ch);
			i++;
			continue;
		}
		const numMatch = clean.slice(i).match(/^\d+(?:\.\d+)?(?:e[+-]?\d+)?/i);
		if (numMatch) {
			tokens.push(numMatch[0]);
			i += numMatch[0].length;
			continue;
		}
		const idMatch = clean.slice(i).match(/^[a-zA-Z_][a-zA-Z0-9_]*/);
		if (idMatch) {
			tokens.push(idMatch[0]);
			i += idMatch[0].length;
			continue;
		}
		throw new Error(`Unsupported token near "${clean.slice(i, i + 12)}"`);
	}

	let pos = 0;
	const peek = () => tokens[pos];
	const consume = () => tokens[pos++];

	const gcdFn = (a: number, b: number): number => {
		let x = Math.abs(Math.trunc(a));
		let y = Math.abs(Math.trunc(b));
		while (y !== 0) {
			const t = y;
			y = x % y;
			x = t;
		}
		return x;
	};

	const parseExpr = (): number => parseAddSub();

	const parseAddSub = (): number => {
		let left = parseMulDiv();
		while (peek() === "+" || peek() === "-") {
			const op = consume();
			const right = parseMulDiv();
			left = op === "+" ? left + right : left - right;
		}
		return left;
	};

	const parseMulDiv = (): number => {
		let left = parsePow();
		while (peek() === "*" || peek() === "/" || peek() === "%") {
			const op = consume();
			const right = parsePow();
			if (op === "*") left *= right;
			else if (op === "/") left /= right;
			else left = ((left % right) + right) % right;
		}
		return left;
	};

	const parsePow = (): number => {
		const base = parseUnary();
		if (peek() === "**") {
			consume();
			return Math.pow(base, parsePow());
		}
		return base;
	};

	const parseUnary = (): number => {
		if (peek() === "-") {
			consume();
			return -parseUnary();
		}
		if (peek() === "+") {
			consume();
			return parseUnary();
		}
		return parsePrimary();
	};

	const parsePrimary = (): number => {
		const tok = peek();
		if (!tok) throw new Error("Unexpected end of expression");
		if (tok === "(") {
			consume();
			const val = parseExpr();
			if (consume() !== ")") throw new Error("Expected ')'");
			return val;
		}
		if (/^\d/.test(tok)) {
			consume();
			return Number(tok);
		}
		if (/^[a-zA-Z_]/.test(tok)) {
			consume();
			const lower = tok.toLowerCase();
			if (peek() !== "(") {
				if (lower === "pi") return Math.PI;
				if (lower === "e") return Math.E;
				throw new Error(`Unknown identifier: ${tok}`);
			}
			consume(); // "("
			const args: number[] = [];
			if (peek() !== ")") {
				args.push(parseExpr());
				while (peek() === ",") {
					consume();
					args.push(parseExpr());
				}
			}
			if (consume() !== ")") throw new Error("Expected ')' after arguments");
			switch (lower) {
				case "sqrt":
					return Math.sqrt(args[0] ?? 0);
				case "abs":
					return Math.abs(args[0] ?? 0);
				case "floor":
					return Math.floor(args[0] ?? 0);
				case "ceil":
					return Math.ceil(args[0] ?? 0);
				case "round":
					return Math.round(args[0] ?? 0);
				case "sin":
					return Math.sin(args[0] ?? 0);
				case "cos":
					return Math.cos(args[0] ?? 0);
				case "log":
					return Math.log(args[0] ?? 1);
				case "pow":
					return Math.pow(args[0] ?? 0, args[1] ?? 1);
				case "min":
					return Math.min(...args);
				case "max":
					return Math.max(...args);
				case "gcd":
					return gcdFn(args[0] ?? 0, args[1] ?? 0);
				case "mod": {
					const a = args[0] ?? 0;
					const m = args[1] ?? 1;
					return ((a % m) + m) % m;
				}
				default:
					throw new Error(`Unknown function: ${tok}`);
			}
		}
		throw new Error(`Unexpected token: ${tok}`);
	};

	const val = parseExpr();
	if (pos < tokens.length) throw new Error(`Unexpected token: ${tokens[pos]}`);
	return val;
}

export async function executeDesktopTool(
	name: string,
	rawArgsJson: string,
	ctx: { db: LocalDatabase; conversationId: string; projectId?: string | null },
): Promise<{
	summary: string;
	resultJson: string;
	sources?: Array<{ title: string; url: string }>;
}> {
	let args: Record<string, unknown> = {};
	try {
		args = rawArgsJson.trim() ? (JSON.parse(rawArgsJson) as Record<string, unknown>) : {};
	} catch {
		return {
			summary: `${name} (invalid JSON args)`,
			resultJson: JSON.stringify({ error: "Invalid JSON arguments" }),
		};
	}

	if (name === "web_search") {
		const query = String(args.query ?? "").trim();
		if (!query) {
			return {
				summary: "web_search (empty query)",
				resultJson: JSON.stringify({ error: "Missing query" }),
			};
		}
		const results = await searchWebLocal(query);
		return {
			summary: `Searched "${query}" (${results.length} sources)`,
			resultJson: JSON.stringify({ query, results }),
			sources: results.map((r) => ({ title: r.title, url: r.url })),
		};
	}

	if (name === "fetch_webpage") {
		const urlStr = String(args.url ?? "").trim();
		try {
			const url = new URL(urlStr);
			if (url.protocol !== "http:" && url.protocol !== "https:") {
				throw new Error("Only http/https URLs are supported.");
			}
			if (isPrivateHost(url.hostname)) {
				throw new Error("Private or localhost addresses are blocked.");
			}
			const ctrl = new AbortController();
			const timer = setTimeout(() => ctrl.abort(), 6000);
			try {
				const res = await fetch(url.toString(), {
					signal: ctrl.signal,
					headers: {
						"User-Agent":
							"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
						Accept: "text/html,application/xhtml+xml,text/plain,*/*",
					},
				});
				const html = res.ok ? await res.text() : "";
				const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
				const title = titleMatch?.[1]
					? decodeHtmlEntities(titleMatch[1]).replace(/\s+/g, " ").trim()
					: "";
				let text = decodeHtmlEntities(
					html
						.replace(/<script[\s\S]*?<\/script>/gi, " ")
						.replace(/<style[\s\S]*?<\/style>/gi, " ")
						.replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
						.replace(/<svg[\s\S]*?<\/svg>/gi, " ")
						.replace(/<nav[\s\S]*?<\/nav>/gi, " ")
						.replace(/<footer[\s\S]*?<\/footer>/gi, " ")
						.replace(/<[^>]+>/g, " "),
				)
					.replace(/\s+/g, " ")
					.trim()
					.slice(0, 9000);

				if (text.length < 220) {
					const crawled = await crawlExaMcp(url.toString());
					if (crawled) text = crawled;
				}
				if (!text) {
					throw new Error(`HTTP ${res.status} returned empty body`);
				}
				return {
					summary: `Read ${url.hostname} (${text.length.toLocaleString()} chars)`,
					resultJson: JSON.stringify({
						url: url.toString(),
						...(title ? { title } : {}),
						text,
					}),
					sources: [{ title: title || url.hostname, url: url.toString() }],
				};
			} finally {
				clearTimeout(timer);
			}
		} catch (err) {
			const msg = err instanceof Error ? err.message : "Fetch failed";
			return {
				summary: `fetch_webpage failed: ${msg}`,
				resultJson: JSON.stringify({ error: msg }),
			};
		}
	}

	if (name === "calculate") {
		const expr = String(args.expression ?? "").trim();
		try {
			const value = evaluateMathExpression(expr);
			return {
				summary: `calculate("${expr}") = ${value}`,
				resultJson: JSON.stringify({ expression: expr, result: value }),
			};
		} catch (err) {
			const msg = err instanceof Error ? err.message : "Evaluation error";
			return {
				summary: `calculate failed: ${msg}`,
				resultJson: JSON.stringify({ error: msg }),
			};
		}
	}

	if (name === "run_code") {
		const code = String(args.code ?? "");
		if (!code.trim()) {
			return {
				summary: "run_code skipped (empty code)",
				resultJson: JSON.stringify({ error: "Missing code" }),
			};
		}
		const logs: string[] = [];
		const sandboxConsole = {
			log: (...vals: unknown[]) => logs.push(vals.map((v) => (typeof v === "string" ? v : JSON.stringify(v))).join(" ")),
			error: (...vals: unknown[]) => logs.push(vals.map((v) => String(v)).join(" ")),
			warn: (...vals: unknown[]) => logs.push(vals.map((v) => String(v)).join(" ")),
		};
		try {
			const ctxObj = Object.create(null) as Record<string, unknown>;
			ctxObj.console = sandboxConsole;
			ctxObj.Math = Math;
			ctxObj.JSON = JSON;
			ctxObj.Array = Array;
			ctxObj.Object = Object;
			ctxObj.Number = Number;
			ctxObj.String = String;
			ctxObj.Boolean = Boolean;
			ctxObj.BigInt = BigInt;
			ctxObj.Set = Set;
			ctxObj.Map = Map;
			const context = vm.createContext(ctxObj);
			const wrapped = `"use strict";\n${code}`;
			const result = vm.runInContext(wrapped, context, { timeout: 2000 });
			const outText = logs.join("\n").slice(0, 6000);
			return {
				summary: `Executed JS sandbox (${logs.length} log line${logs.length === 1 ? "" : "s"})`,
				resultJson: JSON.stringify({
					stdout: outText,
					result: result === undefined ? null : result,
				}),
			};
		} catch (err) {
			const msg = err instanceof Error ? err.message : "Sandbox execution failed";
			return {
				summary: `run_code failed: ${msg}`,
				resultJson: JSON.stringify({ error: msg, stdout: logs.join("\n").slice(0, 2000) }),
			};
		}
	}

	if (name === "run_python") {
		const code = String(args.code ?? "");
		if (!code.trim()) {
			return {
				summary: "run_python skipped (empty code)",
				resultJson: JSON.stringify({ error: "code is required" }),
			};
		}
		const py = resolvePythonExecutable();
		if (!py) {
			return {
				summary: "run_python unavailable (Python not found)",
				resultJson: JSON.stringify({ error: "Python executable not found on this machine." }),
			};
		}
		const sandboxDir = mkdtempSync(join(tmpdir(), "opengpt-py-"));
		try {
			const cleanEnv: NodeJS.ProcessEnv = {
				PATH: process.env.PATH ?? "",
				SYSTEMROOT: process.env.SYSTEMROOT ?? "",
				TEMP: sandboxDir,
				TMP: sandboxDir,
				PYTHONIOENCODING: "utf-8",
			};
			const { stdout, stderr } = await execFileAsync(
				py.cmd,
				[...py.prefix, "-I", "-c", code],
				{
					cwd: sandboxDir,
					env: cleanEnv,
					timeout: 4000,
					maxBuffer: 1024 * 1024,
					windowsHide: true,
				},
			);
			const outText = stdout.trim().slice(0, 6000);
			const errText = stderr.trim().slice(0, 2000);
			return {
				summary: `Executed Python (${outText ? outText.split(/\r?\n/).length : 0} line${outText.split(/\r?\n/).length === 1 ? "" : "s"})`,
				resultJson: JSON.stringify({
					stdout: outText,
					...(errText ? { stderr: errText } : {}),
				}),
			};
		} catch (err) {
			const e = err as { stdout?: string; stderr?: string; message?: string; killed?: boolean };
			const msg = e.killed
				? "Execution timed out (4s limit)."
				: (e.stderr?.trim() || e.message || "Python execution failed").slice(0, 1200);
			return {
				summary: `run_python failed: ${msg.slice(0, 60)}`,
				resultJson: JSON.stringify({
					error: msg,
					stdout: (e.stdout ?? "").trim().slice(0, 2000),
				}),
			};
		} finally {
			try {
				rmSync(sandboxDir, { recursive: true, force: true });
			} catch {
				// ignore cleanup failure
			}
		}
	}

	if (name === "search_documents") {
		const query = String(args.query ?? "").trim();
		const projectOnly = Boolean(args.projectOnly);
		const hits = ctx.db.searchRag(query, {
			projectId: projectOnly ? ctx.projectId : undefined,
			conversationId: projectOnly ? undefined : ctx.conversationId,
			sourceTypes: ["project_file", "chat_attachment"],
			limit: 8,
		});
		return {
			summary: `Searched local docs ("${query}" → ${hits.length} chunks)`,
			resultJson: JSON.stringify({
				query,
				hits: hits.map((h) => ({
					title: h.title,
					sourceType: h.sourceType,
					content: h.content,
				})),
			}),
		};
	}

	if (name === "search_memories") {
		const query = String(args.query ?? "").trim();
		const memHits = ctx.db.searchPastConversationsAndMemories(query, 6);
		const ragHits = ctx.db.searchRag(query, {
			sourceTypes: ["brain_entry", "chat_message"],
			limit: 6,
		});
		return {
			summary: `Recalled Brain & past chats ("${query}" → ${memHits.length + ragHits.length} hits)`,
			resultJson: JSON.stringify({
				query,
				memoriesAndChats: memHits,
				semanticRecall: ragHits.map((h) => ({
					title: h.title,
					sourceType: h.sourceType,
					content: h.content,
				})),
			}),
		};
	}

	if (name === "search_images") {
		const query = String(args.query ?? "").trim();
		const rawLimit = Number(args.limit ?? 4);
		const limit = Number.isFinite(rawLimit)
			? Math.max(1, Math.min(6, Math.round(rawLimit)))
			: 4;
		if (!query) {
			return {
				summary: "search_images skipped (empty query)",
				resultJson: JSON.stringify({ error: "query required", images: [] }),
			};
		}
		try {
			const images = await searchWebImagesLocal(query, limit);
			return {
				summary: `Found ${images.length} web reference image${images.length === 1 ? "" : "s"} for "${query}"`,
				sources: images.slice(0, 4).map((img) => ({
					title: img.title,
					url: img.sourceUrl,
				})),
				resultJson: JSON.stringify({
					query,
					note: "All images below are retrieved web references (isGenerated: false). Preserve sourceUrl and license when rendering inside ```images JSON.",
					images,
				}),
			};
		} catch (err) {
			const msg = err instanceof Error ? err.message : "Image search failed";
			return {
				summary: `search_images failed: ${msg}`,
				resultJson: JSON.stringify({ error: msg, images: [] }),
			};
		}
	}

	if (name === "save_memory") {
		const subject = String(args.subject ?? "").trim();
		const content = String(args.content ?? "").trim();
		const rawLayer = String(args.layer ?? "profile");
		const layer = (
			rawLayer === "episodic" || rawLayer === "knowledge" || rawLayer === "project"
				? rawLayer
				: "profile"
		) as "profile" | "episodic" | "knowledge" | "project";
		if (!subject || !content) {
			return {
				summary: "save_memory skipped (missing fields)",
				resultJson: JSON.stringify({ error: "subject and content required" }),
			};
		}
		const hasConv = ctx.conversationId ? Boolean(ctx.db.getConversation(ctx.conversationId)) : false;
		const saved = ctx.db.addMemory({
			id: randomUUID(),
			layer,
			subject,
			content,
			sourceConversationId: hasConv ? ctx.conversationId : null,
		});
		const categoryPath =
			typeof args.categoryPath === "string" && args.categoryPath.trim()
				? args.categoryPath.trim()
				: layer === "project"
					? "projects"
					: layer === "episodic"
						? "decisions"
						: "identity";
		const brainEntry = ctx.db.upsertBrainEntry({
			categoryPath,
			topicKey: typeof args.topicKey === "string" ? args.topicKey : undefined,
			title: subject,
			content,
			entryType:
				typeof args.entryType === "string"
					? (args.entryType as "fact" | "preference" | "like" | "dislike" | "decision" | "focus" | "pattern")
					: "fact",
			sourceConversationId: hasConv ? ctx.conversationId : null,
		});
		return {
			summary: `Saved to Brain [${brainEntry.categoryPath}]: "${saved.subject}"`,
			resultJson: JSON.stringify({
				ok: true,
				id: saved.id,
				brainId: brainEntry.id,
				categoryPath: brainEntry.categoryPath,
				subject: saved.subject,
			}),
		};
	}

	return {
		summary: `Unknown tool: ${name}`,
		resultJson: JSON.stringify({ error: `Unknown tool: ${name}` }),
	};
}
