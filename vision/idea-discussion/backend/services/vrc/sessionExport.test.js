import zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  buildDebateHtml,
  buildIllustrationHtml,
  buildOpinionHtml,
  contentDisposition,
} from "./reportExport.js";
import { crc32, createZip, safeFileName } from "./zipWriter.js";

/** テスト用の最小 ZIP リーダー（中央ディレクトリをたどって展開する） */
function readZip(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const out = {};
  for (let i = 0; i < count; i++) {
    expect(buf.readUInt32LE(p)).toBe(0x02014b50);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    const lNameLen = buf.readUInt16LE(local + 26);
    const lExtra = buf.readUInt16LE(local + 28);
    const body = buf.subarray(
      local + 30 + lNameLen + lExtra,
      local + 30 + lNameLen + lExtra + csize
    );
    const data = method === 8 ? zlib.inflateRawSync(body) : body;
    expect(crc32(data)).toBe(crc);
    out[name] = data;
    p += 46 + nameLen;
  }
  return out;
}

describe("zipWriter", () => {
  it("round-trips files with Japanese names and binary data", () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]);
    const zip = createZip([
      { name: "README.txt", data: "開催ログ\n".repeat(50) },
      { name: "reports/01_信頼と安心/opinion.png", data: png },
    ]);
    const files = readZip(zip);
    expect(files["README.txt"].toString("utf8")).toBe("開催ログ\n".repeat(50));
    expect(
      Buffer.compare(files["reports/01_信頼と安心/opinion.png"], png)
    ).toBe(0);
  });

  it("computes the standard CRC-32", () => {
    expect(crc32(Buffer.from("123456789"))).toBe(0xcbf43926);
  });

  it("makes safe file names", () => {
    expect(safeFileName('a/b:c*?"<>| d')).toBe("a_b_c_______d");
    expect(safeFileName("..隠し")).toBe("隠し");
    expect(safeFileName("")).toBe("untitled");
    expect(Array.from(safeFileName("あ".repeat(100), 10))).toHaveLength(10);
  });
});

describe("reportExport", () => {
  it("escapes participant-derived text in the opinion report", () => {
    const html = buildOpinionHtml({
      themeTitle: "テーマ",
      questionText: "問い<script>",
      report: {
        introduction: "導入 & <b>",
        issues: [{ title: "<img onerror=x>", description: "説明" }],
      },
    });
    expect(html).toContain("問い&lt;script&gt;");
    expect(html).toContain("導入 &amp; &lt;b&gt;");
    expect(html).toContain("&lt;img onerror=x&gt;");
    expect(html).not.toContain("<script>");
    expect(html).toContain("Content-Security-Policy");
  });

  it("renders debate axes and points", () => {
    const html = buildDebateHtml({
      themeTitle: "T",
      questionText: "Q",
      debate: {
        axes: [
          { title: "軸", options: [{ label: "賛成", description: "理由" }] },
        ],
        agreementPoints: ["合意1"],
        disagreementPoints: [],
      },
    });
    expect(html).toContain("賛成");
    expect(html).toContain("<li>合意1</li>");
    expect(html).toContain("（なし）");
  });

  it("injects a no-script CSP into LLM-generated illustration HTML", () => {
    const withHead = buildIllustrationHtml({
      html: "<html><head><title>x</title></head><body><script>alert(1)</script></body></html>",
    });
    expect(withHead.indexOf("Content-Security-Policy")).toBeLessThan(
      withHead.indexOf("<title>")
    );
    expect(withHead).toMatch(/default-src 'none'/);
    const fragment = buildIllustrationHtml({ html: "<div>本文</div>" });
    expect(fragment).toMatch(
      /^<!doctype html>.*Content-Security-Policy.*<div>本文<\/div>/s
    );
  });

  it("builds a Content-Disposition with an RFC 5987 UTF-8 name", () => {
    const v = contentDisposition("信頼_意見まとめ.png");
    expect(v).toContain('filename="________.png"');
    expect(v).toContain(
      `filename*=UTF-8''${encodeURIComponent("信頼_意見まとめ.png")}`
    );
  });
});
