export interface WebSearchResult {
	title: string;
	url: string;
	snippet: string;
	source?: string;
	published?: string;
}

const BROWSER_UA =
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export function decodeHtmlEntities(input: string): string {
	return input
		.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
		.replace(/&amp;/gi, "&")
		.replace(/&lt;/gi, "<")
		.replace(/&gt;/gi, ">")
		.replace(/&quot;/gi, '"')
		.replace(/&#0*39;|&apos;/gi, "'")
		.replace(/&nbsp;/gi, " ")
		.replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
			const code = Number.parseInt(hex, 16);
			return Number.isFinite(code) ? String.fromCodePoint(code) : "";
		})
		.replace(/&#(\d+);/g, (_m, dec: string) => {
			const code = Number.parseInt(dec, 10);
			return Number.isFinite(code) ? String.fromCodePoint(code) : "";
		});
}

function stripTags(input: string): string {
	return decodeHtmlEntities(input)
		.replace(/<[^>]+>/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

function normalizeUrl(raw: string): string {
	try {
		const u = new URL(raw);
		u.hash = "";
		return u.toString().replace(/\/+$/, "");
	} catch {
		return raw.trim();
	}
}

async function fetchWithTimeout(
	url: string,
	init: RequestInit = {},
	timeoutMs = 5500,
): Promise<Response> {
	const ctrl = new AbortController();
	const timer = setTimeout(() => ctrl.abort(), timeoutMs);
	try {
		return await fetch(url, { ...init, signal: ctrl.signal });
	} finally {
		clearTimeout(timer);
	}
}

export function parseExaMcpPayload(rawBody: string): WebSearchResult[] {
	const results: WebSearchResult[] = [];
	const dataLines = rawBody
		.split(/\r?\n/)
		.filter((l) => l.startsWith("data:"))
		.map((l) => l.slice(5).trim())
		.filter(Boolean);

	const jsonStrings =
		dataLines.length > 0 ? dataLines : rawBody.trim().startsWith("{") ? [rawBody.trim()] : [];

	const textChunks: string[] = [];
	for (const js of jsonStrings) {
		try {
			const parsed = JSON.parse(js) as {
				result?: {
					isError?: boolean;
					content?: Array<{ type?: string; text?: string }>;
				};
			};
			if (parsed.result?.isError) continue;
			for (const item of parsed.result?.content ?? []) {
				if (item.text) textChunks.push(item.text);
			}
		} catch {
			// ignore malformed line
		}
	}

	const combined = textChunks.join("\n---\n");
	if (!combined.trim()) return results;

	const blocks = combined.split(/\n-{3,}\n/);
	for (const block of blocks) {
		const titleMatch = block.match(/^Title:\s*(.+)$/im);
		const urlMatch = block.match(/^URL:\s*(https?:\/\/\S+)$/im);
		const pubMatch = block.match(/^Published(?:\s+Date)?:\s*(.+)$/im);
		if (!urlMatch?.[1]) continue;

		const url = urlMatch[1].trim();
		const title = (titleMatch?.[1] ?? url).trim();
		const published = pubMatch?.[1]?.trim();
		const bodyAfterHeader = block
			.replace(/^Title:.*\r?\n?/im, "")
			.replace(/^URL:.*\r?\n?/im, "")
			.replace(/^Published.*?\r?\n?/im, "")
			.replace(/^Author:.*\r?\n?/im, "")
			.replace(/^(?:Highlights|Text|Summary):\s*/im, "")
			.replace(/\s+/g, " ")
			.trim();

		let host = "web";
		try {
			host = new URL(url).hostname.replace(/^www\./, "");
		} catch {
			// ignore
		}

		results.push({
			title,
			url,
			snippet: bodyAfterHeader.slice(0, 520),
			source: host,
			...(published && published !== "N/A" ? { published } : {}),
		});
	}

	return results;
}

async function searchExaMcp(
	query: string,
	numResults = 7,
): Promise<WebSearchResult[]> {
	const res = await fetch("https://mcp.exa.ai/mcp", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Accept: "application/json, text/event-stream",
		},
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method: "tools/call",
			params: {
				name: "web_search_exa",
				arguments: { query, numResults },
			},
		}),
		signal: AbortSignal.timeout(5500),
	});
	if (!res.ok) return [];
	const raw = await res.text();
	return parseExaMcpPayload(raw);
}

export async function crawlExaMcp(url: string): Promise<string | null> {
	try {
		const res = await fetch("https://mcp.exa.ai/mcp", {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Accept: "application/json, text/event-stream",
			},
			body: JSON.stringify({
				jsonrpc: "2.0",
				id: 1,
				method: "tools/call",
				params: {
					name: "crawling_exa",
					arguments: { url, maxCharacters: 9000 },
				},
			}),
			signal: AbortSignal.timeout(6500),
		});
		if (!res.ok) return null;
		const raw = await res.text();
		const lines = raw
			.split(/\r?\n/)
			.filter((l) => l.startsWith("data:"))
			.map((l) => l.slice(5).trim());
		const texts: string[] = [];
		for (const line of lines.length > 0 ? lines : [raw]) {
			try {
				const parsed = JSON.parse(line) as {
					result?: { isError?: boolean; content?: Array<{ text?: string }> };
				};
				if (parsed.result?.isError) continue;
				for (const c of parsed.result?.content ?? []) {
					if (c.text) texts.push(c.text);
				}
			} catch {
				// ignore
			}
		}
		const joined = texts.join("\n").trim();
		return joined.length > 80 ? joined.slice(0, 9000) : null;
	} catch {
		return null;
	}
}

async function searchGoogleNewsRss(query: string): Promise<WebSearchResult[]> {
	const res = await fetch(
		`https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`,
		{
			headers: { "User-Agent": BROWSER_UA },
			signal: AbortSignal.timeout(4000),
		},
	);
	if (!res.ok) return [];
	const xml = await res.text();
	const items = xml.match(/<item>[\s\S]*?<\/item>/gi) ?? [];
	const out: WebSearchResult[] = [];
	for (const item of items.slice(0, 5)) {
		const title = stripTags(item.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? "");
		const link = decodeHtmlEntities(
			item.match(/<link>([\s\S]*?)<\/link>/i)?.[1] ?? "",
		).trim();
		const desc = stripTags(
			item.match(/<description>([\s\S]*?)<\/description>/i)?.[1] ?? "",
		);
		const source = stripTags(
			item.match(/<source[^>]*>([\s\S]*?)<\/source>/i)?.[1] ?? "Google News",
		);
		const pubDate = stripTags(
			item.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] ?? "",
		);
		if (!title || !link) continue;
		out.push({
			title,
			url: link,
			snippet: desc || title,
			source,
			...(pubDate ? { published: pubDate } : {}),
		});
	}
	return out;
}

async function searchWikipediaExtracts(query: string): Promise<WebSearchResult[]> {
	const res = await fetch(
		`https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(query)}&gsrlimit=3&prop=extracts|info&inprop=url&exintro=1&explaintext=1&exchars=420&format=json`,
		{
			headers: { "User-Agent": "OpenGPT/1.0 (local desktop assistant)" },
			signal: AbortSignal.timeout(3500),
		},
	);
	if (!res.ok) return [];
	const json = (await res.json()) as {
		query?: {
			pages?: Record<
				string,
				{
					index?: number;
					title?: string;
					fullurl?: string;
					extract?: string;
				}
			>;
		};
	};
	const pages = Object.values(json.query?.pages ?? {}).sort(
		(a, b) => (a.index ?? 99) - (b.index ?? 99),
	);
	return pages
		.filter((p) => p.title && p.fullurl)
		.map((p) => ({
			title: p.title!,
			url: p.fullurl!,
			snippet: (p.extract ?? "").trim() || `Wikipedia article: ${p.title}`,
			source: "en.wikipedia.org",
		}));
}

async function searchDuckDuckGoInstant(query: string): Promise<WebSearchResult[]> {
	const res = await fetch(
		`https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`,
		{ signal: AbortSignal.timeout(3500) },
	);
	if (!res.ok) return [];
	const data = (await res.json()) as {
		Heading?: string;
		AbstractText?: string;
		AbstractURL?: string;
		RelatedTopics?: Array<{ Text?: string; FirstURL?: string }>;
	};
	const out: WebSearchResult[] = [];
	if (data.AbstractText && data.AbstractURL) {
		out.push({
			title: data.Heading || query,
			url: data.AbstractURL,
			snippet: data.AbstractText,
			source: "duckduckgo.com",
		});
	}
	for (const topic of data.RelatedTopics ?? []) {
		if (topic.Text && topic.FirstURL && out.length < 3) {
			out.push({
				title: topic.Text.split(" - ")[0]?.slice(0, 80) || query,
				url: topic.FirstURL,
				snippet: topic.Text,
				source: "duckduckgo.com",
			});
		}
	}
	return out;
}

/**
 * Fast, free, keyless multi-source live web search:
 * 1) Exa MCP neural web search (`web_search_exa`) for general pages, docs, tutorials & current sites
 * 2) Wikipedia Extracts & DDG Instant Answer in parallel (~600ms total latency)
 * 3) Google News RSS added automatically for news/current-event queries or sparse fallback
 */
export async function searchWebLocal(
	q: string,
	limit = 8,
): Promise<WebSearchResult[]> {
	const query = q.trim();
	if (!query) return [];

	const isNewsLike =
		/\b(news|latest|today|yesterday|this week|2025|2026|release|update|announced|price|score|match|stock)\b/i.test(
			query,
		);

	const [exaSettled, wikiSettled, newsSettled, ddgSettled] =
		await Promise.allSettled([
			searchExaMcp(query, Math.min(8, Math.max(4, limit))),
			searchWikipediaExtracts(query),
			isNewsLike ? searchGoogleNewsRss(query) : Promise.resolve([]),
			searchDuckDuckGoInstant(query),
		]);

	const combined: WebSearchResult[] = [];
	const pushAll = (items: WebSearchResult[]) => {
		for (const item of items) combined.push(item);
	};

	if (exaSettled.status === "fulfilled") pushAll(exaSettled.value);
	if (isNewsLike && newsSettled.status === "fulfilled") pushAll(newsSettled.value);
	if (wikiSettled.status === "fulfilled") pushAll(wikiSettled.value);
	if (ddgSettled.status === "fulfilled") pushAll(ddgSettled.value);

	// If Exa returned very few hits and we hadn't fetched news yet, fetch Google News RSS as fast backup
	if (combined.length < 3 && !isNewsLike) {
		try {
			pushAll(await searchGoogleNewsRss(query));
		} catch {
			// ignore
		}
	}

	const seenUrls = new Set<string>();
	const deduped: WebSearchResult[] = [];
	for (const r of combined) {
		const norm = normalizeUrl(r.url);
		if (!norm || seenUrls.has(norm)) continue;
		seenUrls.add(norm);
		deduped.push(r);
		if (deduped.length >= limit) break;
	}

	return deduped;
}

export interface WebImageResult {
	url: string;
	thumbUrl: string;
	title: string;
	sourceUrl: string;
	sourceDomain: string;
	author?: string;
	license?: string;
	width?: number;
	height?: number;
	isGenerated: false;
}

function stripHtmlTags(raw: string): string {
	return decodeHtmlEntities(raw.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

async function searchWikimediaCommonsImages(
	query: string,
	limit: number,
): Promise<WebImageResult[]> {
	const endpoint =
		`https://commons.wikimedia.org/w/api.php?action=query&generator=search` +
		`&gsrnamespace=6&gsrsearch=${encodeURIComponent(query)}` +
		`&gsrlimit=${Math.min(12, Math.max(4, limit * 2))}` +
		`&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=800&format=json&origin=*`;
	const res = await fetchWithTimeout(endpoint, {
		headers: {
			Accept: "application/json",
			"User-Agent": "OpenGPTDesktop/1.0 (https://opengpt.local)",
		},
	});
	if (!res.ok) return [];
	const data = (await res.json()) as {
		query?: {
			pages?: Record<
				string,
				{
					title?: string;
					imageinfo?: Array<{
						url?: string;
						thumburl?: string;
						descriptionurl?: string;
						mime?: string;
						width?: number;
						height?: number;
						extmetadata?: {
							Artist?: { value?: string };
							LicenseShortName?: { value?: string };
							ImageDescription?: { value?: string };
						};
					}>;
				}
			>;
		};
	};
	const pages = Object.values(data.query?.pages ?? {});
	const out: WebImageResult[] = [];
	for (const p of pages) {
		const info = p.imageinfo?.[0];
		if (!info?.url || !info.descriptionurl) continue;
		const mime = (info.mime ?? "").toLowerCase();
		if (
			!mime.startsWith("image/") ||
			mime === "image/tiff" ||
			mime === "image/x-icon"
		) {
			continue;
		}
		if (info.width && info.width < 220 && mime !== "image/svg+xml") continue;
		const titleRaw = (p.title ?? "").replace(/^File:/i, "").replace(/\.[a-z0-9]+$/i, "");
		const desc = info.extmetadata?.ImageDescription?.value
			? stripHtmlTags(info.extmetadata.ImageDescription.value).slice(0, 90)
			: "";
		out.push({
			url: info.url,
			thumbUrl: info.thumburl ?? info.url,
			title: (titleRaw || desc || query).slice(0, 100),
			sourceUrl: info.descriptionurl,
			sourceDomain: "commons.wikimedia.org",
			author: info.extmetadata?.Artist?.value
				? stripHtmlTags(info.extmetadata.Artist.value).slice(0, 80)
				: undefined,
			license: info.extmetadata?.LicenseShortName?.value
				? stripHtmlTags(info.extmetadata.LicenseShortName.value).slice(0, 40)
				: undefined,
			width: info.width,
			height: info.height,
			isGenerated: false,
		});
		if (out.length >= limit) break;
	}
	return out;
}

async function searchOpenverseImages(
	query: string,
	limit: number,
): Promise<WebImageResult[]> {
	const endpoint = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page_size=${Math.min(12, Math.max(4, limit))}`;
	const res = await fetchWithTimeout(endpoint, {
		headers: {
			Accept: "application/json",
			"User-Agent": "OpenGPTDesktop/1.0 (https://opengpt.local)",
		},
	});
	if (!res.ok) return [];
	const data = (await res.json()) as {
		results?: Array<{
			title?: string;
			url?: string;
			thumbnail?: string;
			foreign_landing_url?: string;
			creator?: string;
			license?: string;
			source?: string;
			width?: number;
			height?: number;
		}>;
	};
	const out: WebImageResult[] = [];
	for (const r of data.results ?? []) {
		if (!r.url || !r.foreign_landing_url) continue;
		if (!/^https?:\/\//i.test(r.url)) continue;
		let domain = r.source ?? "";
		try {
			domain = new URL(r.foreign_landing_url).hostname.replace(/^www\./, "");
		} catch {
			// keep fallback
		}
		out.push({
			url: r.url,
			thumbUrl: r.thumbnail || r.url,
			title: (r.title ?? query).slice(0, 100),
			sourceUrl: r.foreign_landing_url,
			sourceDomain: domain || "openverse.org",
			author: r.creator?.slice(0, 80),
			license: r.license ? `CC ${r.license.toUpperCase()}` : undefined,
			width: r.width,
			height: r.height,
			isGenerated: false,
		});
		if (out.length >= limit) break;
	}
	return out;
}

/**
 * Free, keyless web reference image search (Wikimedia Commons + Openverse).
 * Preserves attribution, original page links, and marks every result `isGenerated: false`.
 */
export async function searchWebImagesLocal(
	q: string,
	limit = 6,
): Promise<WebImageResult[]> {
	const query = q.trim();
	if (!query) return [];
	const [wikiSettled, openverseSettled] = await Promise.allSettled([
		searchWikimediaCommonsImages(query, limit),
		searchOpenverseImages(query, limit),
	]);
	const merged: WebImageResult[] = [];
	if (openverseSettled.status === "fulfilled") merged.push(...openverseSettled.value);
	if (wikiSettled.status === "fulfilled") merged.push(...wikiSettled.value);

	const seen = new Set<string>();
	const deduped: WebImageResult[] = [];
	for (const img of merged) {
		const key = normalizeUrl(img.url);
		if (!key || seen.has(key)) continue;
		seen.add(key);
		deduped.push(img);
		if (deduped.length >= limit) break;
	}
	return deduped;
}
