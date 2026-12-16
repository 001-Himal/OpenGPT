import JSZip from "jszip";
import { describe, expect, it } from "vitest";

import { parseAttachmentBuffer } from "../electron/files";

describe("parseAttachmentBuffer", () => {
	it("extracts plain text cleanly", async () => {
		const res = await parseAttachmentBuffer(
			"notes.md",
			"text/markdown",
			Buffer.from("# MTH401 Syllabus\nUnit I: Logic and Proofs", "utf8"),
		);
		expect(res.text).toContain("MTH401 Syllabus");
	});

	it("extracts slides from PPTX zip", async () => {
		const zip = new JSZip();
		zip.file(
			"ppt/slides/slide1.xml",
			"<p:sld><a:t>Discrete Math Slide One</a:t></p:sld>",
		);
		zip.file(
			"ppt/slides/slide2.xml",
			"<p:sld><a:t>Chinese Remainder Theorem</a:t></p:sld>",
		);
		const buf = await zip.generateAsync({ type: "nodebuffer" });
		const res = await parseAttachmentBuffer(
			"lecture.pptx",
			"application/vnd.openxmlformats-officedocument.presentationml.presentation",
			buf,
		);
		expect(res.text).toContain("Slide 1");
		expect(res.text).toContain("Discrete Math Slide One");
		expect(res.text).toContain("Chinese Remainder Theorem");
	});

	it("extracts worksheet cells from XLSX zip", async () => {
		const zip = new JSZip();
		zip.file(
			"xl/sharedStrings.xml",
			"<sst><si><t>Unit</t></si><si><t>Topic</t></si><si><t>CRT</t></si></sst>",
		);
		zip.file(
			"xl/worksheets/sheet1.xml",
			'<worksheet><sheetData><row><c t="s"><v>0</v></c><c t="s"><v>1</v></c></row><row><c><v>6</v></c><c t="s"><v>2</v></c></row></sheetData></worksheet>',
		);
		const buf = await zip.generateAsync({ type: "nodebuffer" });
		const res = await parseAttachmentBuffer(
			"topics.xlsx",
			"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
			buf,
		);
		expect(res.text).toContain("Unit\tTopic");
		expect(res.text).toContain("6\tCRT");
	});

	it("extracts text from PDF via unpdf without binary garbage", async () => {
		const pdfRaw = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /MediaBox [0 0 300 144] /Contents 5 0 R >> endobj
4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj
5 0 obj << /Length 55 >> stream
BT /F1 18 Tf 20 80 Td (Hello Discrete Math) Tj ET
endstream endobj
xref
0 6
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000115 00000 n 
0000000241 00000 n 
0000000309 00000 n 
trailer << /Size 6 /Root 1 0 R >>
startxref
415
%%EOF`;
		const res = await parseAttachmentBuffer(
			"syllabus.pdf",
			"application/pdf",
			Buffer.from(pdfRaw, "latin1"),
		);
		expect(res.text).toContain("Hello Discrete Math");
	});
});
