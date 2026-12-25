import { describe, expect, it } from "vitest";
import { toStandaloneHtml } from "./reportDownload";

describe("toStandaloneHtml", () => {
  it("スクリプトを止める指定を、本文より先に置く", () => {
    const out = toStandaloneHtml(
      '\n<!doctype html>\n<script>x()</script><html lang="ja"><body>図</body></html>'
    );
    expect(out.match(/<!doctype/gi)).toHaveLength(1);
    expect(out.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(out.indexOf("script-src 'none'")).toBeLessThan(
      out.indexOf("<script>")
    );
    expect(out).toContain("<body>図</body>");
  });
});
