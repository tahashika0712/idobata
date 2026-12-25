// [tahashika] AI の呼び出しの制限時間（timeoutMs）
import OpenAI from "openai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callLLM } from "./llmService";

vi.mock("openai", () => {
  const MockOpenAI = vi.fn();
  MockOpenAI.prototype.chat = { completions: { create: vi.fn() } };
  return { default: MockOpenAI };
});

const messages = [{ role: "user", content: "test" }];
const limits = { retryWithinMs: 20000, timeoutMs: 25000 };
const reply = (content) => ({ choices: [{ message: { content } }] });
const apiError = (status) =>
  Object.assign(new Error(`HTTP ${status}`), { status });

describe("callLLM timeoutMs", () => {
  let create;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    create = new OpenAI().chat.completions.create;
    create.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const settle = (promise) => {
    const startedAt = Date.now();
    return promise.then(
      (value) => ({ value, ms: Date.now() - startedAt }),
      (error) => ({ error, ms: Date.now() - startedAt })
    );
  };

  it("返事が来なければ 25 秒で打ち切り、呼び出しも中止する", async () => {
    create.mockImplementation(() => new Promise(() => {}));
    const result = settle(callLLM(messages, false, "@chat", limits));
    await vi.advanceTimersByTimeAsync(60000);
    const { error, ms } = await result;
    expect(ms).toBe(25000);
    expect(error.errorCode).toBe("A4");
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it("再試行したあとの待ち時間も合計に含める", async () => {
    create
      .mockRejectedValueOnce(apiError(429))
      .mockImplementation(() => new Promise(() => {}));
    const result = settle(callLLM(messages, false, "@chat", limits));
    await vi.advanceTimersByTimeAsync(60000);
    const { error, ms } = await result;
    expect(create).toHaveBeenCalledTimes(2);
    expect(error).toBeDefined();
    expect(ms).toBe(25000);
  });

  it("エラーが続くときは 25 秒より前に本当の原因を返す", async () => {
    create.mockImplementation(() => Promise.reject(apiError(402)));
    const result = settle(callLLM(messages, false, "@chat", limits));
    await vi.advanceTimersByTimeAsync(60000);
    const { error, ms } = await result;
    expect(error.errorCode).toBe("A1");
    expect(ms).toBeLessThan(25000);
  });

  it("時間内の返事はそのまま返し、後から中止しない", async () => {
    create.mockImplementation(
      () => new Promise((r) => setTimeout(() => r(reply("ok")), 24000))
    );
    const result = settle(callLLM(messages, false, "@chat", limits));
    await vi.advanceTimersByTimeAsync(60000);
    expect((await result).value).toBe("ok");
    expect(create.mock.calls[0][1].signal.aborted).toBe(false);
  });

  it("指定しなければ打ち切らない（レポートなど）", async () => {
    create.mockImplementation(
      () => new Promise((r) => setTimeout(() => r(reply("ok")), 120000))
    );
    const result = settle(callLLM(messages, false, "@pro"));
    await vi.advanceTimersByTimeAsync(130000);
    expect((await result).value).toBe("ok");
  });
});
