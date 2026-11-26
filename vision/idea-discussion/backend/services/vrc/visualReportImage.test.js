import { afterEach, describe, expect, it, vi } from "vitest";
import {
  VISUAL_REPORT_ROTATE_MS,
  buildPlaceholderHtml,
  clearVisualReportCache,
  getRotatingImage,
  pickRotation,
} from "./visualReportImage.js";

describe("pickRotation", () => {
  it("cycles through reports every rotation period", () => {
    expect(pickRotation(0, 0)).toBe(-1);
    expect(pickRotation(3, 0)).toBe(0);
    expect(pickRotation(3, VISUAL_REPORT_ROTATE_MS)).toBe(1);
    expect(pickRotation(3, VISUAL_REPORT_ROTATE_MS * 3)).toBe(0);
  });
});

describe("buildPlaceholderHtml", () => {
  it("escapes HTML in the message and keeps line breaks", () => {
    const html = buildPlaceholderHtml("<script>x</script>\n2行目");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;x&lt;/script&gt;<br>2行目");
  });
});

describe("getRotatingImage", () => {
  afterEach(() => {
    clearVisualReportCache();
    vi.unstubAllGlobals();
  });

  it("renders once per report slot and reuses the cached PNG", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    }));
    vi.stubGlobal("fetch", fetchMock);
    const entries = [
      { key: "a:v1", html: "<p>A</p>", title: "A" },
      { key: "b:v1", html: "<p>B</p>", title: "B" },
    ];
    const args = { entries, rendererUrl: "http://renderer", emptyMessage: "none" };

    const first = await getRotatingImage({ ...args, now: 0 });
    await getRotatingImage({ ...args, now: 1000 });
    expect(first).toEqual(Buffer.from([1, 2, 3]));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toMatchObject({ html: "<p>A</p>", title: "A", page: "1 / 2" });

    await getRotatingImage({ ...args, now: VISUAL_REPORT_ROTATE_MS });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).page).toBe("2 / 2");
  });

  it("renders a placeholder when there are no reports and surfaces renderer errors", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 500 })));
    await expect(
      getRotatingImage({ entries: [], rendererUrl: "http://renderer", emptyMessage: "none", now: 0 })
    ).rejects.toThrow("renderer responded 500");
  });
});
