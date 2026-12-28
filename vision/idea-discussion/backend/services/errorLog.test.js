import { EventEmitter } from "node:events";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { errorCodes } from "../middleware/errorCodes.js";
import {
  clearErrorLog,
  errorSummary,
  llmErrorCode,
  recordError,
} from "./errorLog.js";

beforeEach(() => {
  vi.useRealTimers();
  clearErrorLog();
});

describe("llmErrorCode", () => {
  it.each([
    [{ status: 402, message: "requires more credits" }, "A1"],
    [{ status: 403, message: "Key limit exceeded (total limit)" }, "A1"],
    [{ status: 401, message: "No auth credentials found" }, "A2"],
    [{ status: 403, message: "Forbidden" }, "A2"],
    [{ status: 429, message: "Rate limited" }, "A3"],
    [{ status: 503, message: "x" }, "A4"],
    [{ message: "Connection error." }, "A4"],
    [{ status: 404, message: "No endpoints found" }, "A5"],
    [{ status: 400, message: "not a valid model ID" }, "A5"],
    [{ message: "LLM returned empty content." }, "A6"],
  ])("%o -> %s", (error, code) => expect(llmErrorCode(error)).toBe(code));
});

describe("errorSummary", () => {
  it("counts by code and distinct people, and forgets after an hour", () => {
    const t = 1e12;
    recordError({ code: "A1", where: "x", user: "a" }, t);
    recordError({ code: "A1", where: "x", user: "a" }, t + 1);
    recordError({ code: "A1", where: "x", user: "b" }, t + 20 * 60000);
    const s = errorSummary(t + 25 * 60000);
    expect(s.groups[0]).toMatchObject({
      code: "A1",
      lastHour: 3,
      lastTenMinutes: 1,
      users: 2,
    });
    expect(errorSummary(t + 2 * 3600000).groups).toEqual([]);
  });

  it("exposes neither user ids, API keys nor AI output", () => {
    recordError({
      code: "A6",
      where: "x",
      user: "secret-user",
      detail:
        "bad key sk-or-v1-abcdef123456 AIzaSyAbcdef123 AQ.Ab8abcdef Raw response: 会話の内容",
    });
    const out = JSON.stringify(errorSummary());
    expect(out).not.toMatch(/secret-user|abcdef|会話の内容/);
  });
});

describe("errorCodes", () => {
  const call = (url, method = "POST") => {
    const res = new EventEmitter();
    Object.assign(res, { statusCode: 200, locals: {}, writableEnded: false });
    res.status = (c) => {
      res.statusCode = c;
      return res;
    };
    res.json = (b) => {
      res.body = b;
      res.writableEnded = true;
      res.emit("close");
    };
    errorCodes(
      { originalUrl: url, method, body: { userId: "u" } },
      res,
      () => {}
    );
    return res;
  };
  const chat = "/api/themes/abc/chat/messages";

  it("adds a code to failed chat responses and records them", () => {
    const res = call(chat);
    res.status(500).json({ error: "x", code: "A1" });
    expect(res.body.code).toBe("A1");
    const other = call(chat);
    other.status(404).json({ error: "x" });
    expect(other.body).toEqual({ error: "x", code: "C1" });
    expect(
      errorSummary()
        .groups.map((g) => g.code)
        .sort()
    ).toEqual(["A1", "C1"]);
  });

  it("leaves successful responses alone", () => {
    const res = call(chat);
    res.json({ response: "ok" });
    expect(res.body).toEqual({ response: "ok" });
    expect(errorSummary().groups).toEqual([]);
  });

  it("records a time-out only when the visitor waited", () => {
    vi.useFakeTimers();
    call(chat).emit("close");
    expect(errorSummary().groups).toEqual([]);
    const res = call(chat);
    vi.advanceTimersByTime(30000);
    res.emit("close");
    expect(errorSummary().groups[0].code).toBe("N2");
  });

  it("records server errors of other pages, but not of the admin site", () => {
    call("/api/admin/test-chat").status(502).json({});
    call("/api/top-page-data", "GET").status(404).json({});
    expect(errorSummary().groups).toEqual([]);
    call("/api/top-page-data", "GET").status(500).json({});
    expect(errorSummary().groups[0]).toMatchObject({ code: "S1", lastHour: 1 });
  });
});
