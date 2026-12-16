import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

function decodeXmlEntities(raw: string): string {
	return raw
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'");
}

function stripXmlTags(xml: string): string {
	return decodeXmlEntities(
		xml
			.replace(/<\/(a:p|a:tr|w:p|p|row|si)>/gi, "\n")
			.replace(/<[^>]+>/g, " ")
			.replace(/[ \t]+/g, " ")
			.replace(/\n{3,}/g, "\n\n")
			.trim(),
	);
}

async function extractPdfText(buf: Buffer): Promise<string> {
	const { extractText, getDocumentProxy } = await import("unpdf");
	const pdf = await getDocumentProxy(new Uint8Array(buf));
	try {
		const { text } = await extractText(pdf, { mergePages: false });
		const pages = Array.isArray(text) ? text : [String(text ?? "")];
		return pages
			.map((pageText, idx) =>
				pageText.trim() ? `--- Page ${idx + 1} ---\n${pageText.trim()}` : "",
			)
			.filter(Boolean)
			.join("\n\n");
	} finally {
		const doc = pdf as unknown as { destroy?: () => Promise<void> };
		if (typeof doc.destroy === "function") {
			await doc.destroy().catch(() => {});
		}
	}
}

async function extractDocxText(buf: Buffer): Promise<string> {
	const mammoth = await import("mammoth");
	const res = await mammoth.extractRawText({ buffer: buf });
	return res.value?.trim() ?? "";
}

async function extractPptxText(buf: Buffer): Promise<string> {
	const JSZip = (await import("jszip")).default;
	const zip = await JSZip.loadAsync(buf);
	const slideFiles = Object.keys(zip.files)
		.filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
		.sort((a, b) => {
			const na = Number(a.match(/slide(\d+)/i)?.[1] ?? 0);
			const nb = Number(b.match(/slide(\d+)/i)?.[1] ?? 0);
			return na - nb;
		});
	const out: string[] = [];
	for (const fileName of slideFiles) {
		const xml = await zip.files[fileName]!.async("string");
		const txt = stripXmlTags(xml);
		const num = fileName.match(/slide(\d+)/i)?.[1] ?? "";
		if (txt) out.push(`--- Slide ${num} ---\n${txt}`);
	}
	return out.join("\n\n");
}

async function extractXlsxText(buf: Buffer): Promise<string> {
	const JSZip = (await import("jszip")).default;
	const zip = await JSZip.loadAsync(buf);
	const sharedStrings: string[] = [];
	const ssFile = zip.files["xl/sharedStrings.xml"];
	if (ssFile) {
		const ssXml = await ssFile.async("string");
		const matches = ssXml.match(/<si>[\s\S]*?<\/si>/g) ?? [];
		for (const m of matches) {
			sharedStrings.push(stripXmlTags(m).replace(/\n/g, " "));
		}
	}

	const sheets = Object.keys(zip.files)
		.filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name))
		.sort();
	const out: string[] = [];
	for (const sheetName of sheets) {
		const xml = await zip.files[sheetName]!.async("string");
		const rows = xml.match(/<row[\s\S]*?<\/row>/g) ?? [];
		const sheetLines: string[] = [];
		for (const r of rows) {
			const cells = r.match(/<c[\s\S]*?<\/c>/g) ?? [];
			const vals = cells.map((cell) => {
				const isShared = /\bt="s"/.test(cell);
				const vMatch = cell.match(/<v>([^<]*)<\/v>/);
				if (vMatch) {
					const rawVal = vMatch[1] ?? "";
					return isShared ? (sharedStrings[Number(rawVal)] ?? rawVal) : rawVal;
				}
				const inlineMatch = cell.match(/<is>([\s\S]*?)<\/is>/);
				return inlineMatch ? stripXmlTags(inlineMatch[1] ?? "") : "";
			});
			const line = vals.join("\t").trim();
			if (line) sheetLines.push(line);
		}
		if (sheetLines.length > 0) {
			out.push(`--- ${basename(sheetName, ".xml")} ---\n${sheetLines.join("\n")}`);
		}
	}
	return out.join("\n\n");
}

export async function parseAttachmentBuffer(
	name: string,
	mimeType: string,
	buf: Buffer,
	attachmentsDir?: string,
): Promise<{ name: string; sizeBytes: number; text: string; localPath?: string }> {
	let localPath: string | undefined;
	if (attachmentsDir) {
		mkdirSync(attachmentsDir, { recursive: true });
		const safeName = `${Date.now()}-${basename(name).replace(/[^a-zA-Z0-9._-]/g, "_")}`;
		localPath = join(attachmentsDir, safeName);
		writeFileSync(localPath, buf);
	}

	const lower = name.toLowerCase();
	let extracted = "";
	try {
		if (
			mimeType.startsWith("text/") ||
			/\.(txt|md|markdown|csv|tsv|json|xml|html|js|ts|tsx|jsx|py|sql|yaml|yml|toml|rs|go|java|c|cpp|h|css|sh|ps1)$/i.test(
				lower,
			)
		) {
			extracted = buf.toString("utf8");
		} else if (lower.endsWith(".pdf") || mimeType === "application/pdf") {
			extracted = await extractPdfText(buf);
		} else if (
			lower.endsWith(".docx") ||
			mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
		) {
			extracted = await extractDocxText(buf);
		} else if (
			lower.endsWith(".pptx") ||
			mimeType === "application/vnd.openxmlformats-officedocument.presentationml.presentation"
		) {
			extracted = await extractPptxText(buf);
		} else if (
			lower.endsWith(".xlsx") ||
			mimeType === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
		) {
			extracted = await extractXlsxText(buf);
		}
	} catch {
		extracted = "";
	}

	return {
		name,
		sizeBytes: buf.byteLength,
		text: extracted.slice(0, 40_000),
		localPath,
	};
}
