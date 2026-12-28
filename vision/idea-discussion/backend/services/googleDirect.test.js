// [tahashika] Google への直接接続と、OpenRouter への切り替え
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// 送り先ごとに呼び出しを分けて記録する
const { google, openrouter } = vi.hoisted(() => ({
  google: vi.fn(),
  openrouter: vi.fn(),
}));
vi.mock("openai", () => ({
  default: class {
    constructor({ baseURL }) {
      const create = baseURL.includes("googleapis.com") ? google : openrouter;
      this.chat = { completions: { create } };
    }
  },
}));

import { clearErrorLog, errorSummary } from "./errorLog.js";
import {
  googleCost,
  isGoogleDirectModel,
  resetGoogleDirect,
} from "./googleDirect.js";
import { callLLM, probeModel } from "./llmService.js";

const FLASH = "google/gemini-3.8-flash";
const reply = (content) => ({ choices: [{ message: { content } }], usage: {} });
const apiError = (status) =>
  Object.assign(new Error(`HTTP ${status}`), { status });
const ask = (model, opts) =>
  callLLM([{ role: "user", content: "test" }], false, model, opts);

beforeEach(() => {
  vi.stubEnv("GEMINI_API_KEY", "test-google-key");
  vi.stubEnv("LLM_BASE_URL", "");
  resetGoogleDirect();
  clearErrorLog();
  google.mockReset().mockResolvedValue(reply("google"));
  openrouter.mockReset().mockResolvedValue(reply("openrouter"));
  for (const m of ["log", "warn", "error"]) {
    vi.spyOn(console, m).mockImplementation(() => {});
  }
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("送り先の選び方", () => {
  it("Gemini は Google に直接、Google の形式で送る", async () => {
    expect(await ask(FLASH, { reasoning: "low" })).toBe("google");
    expect(openrouter).not.toHaveBeenCalled();
    expect(google.mock.calls[0][0]).toEqual({
      model: "gemini-3.8-flash",
      messages: [{ role: "user", content: "test" }],
      max_tokens: 8192,
      reasoning_effort: "low",
    });
  });

  it("Gemini 以外は OpenRouter に送る", async () => {
    expect(await ask("anthropic/claude-haiku-5.5")).toBe("openrouter");
    expect(google).not.toHaveBeenCalled();
  });

  it("キーが無いとき、送り先を変えているとき、料金の分からないモデルは直接つながない", () => {
    const env = { GEMINI_API_KEY: "k" };
    expect(isGoogleDirectModel(FLASH, env)).toBe(true);
    expect(isGoogleDirectModel(FLASH, {})).toBe(false);
    expect(isGoogleDirectModel(FLASH, { ...env, LLM_BASE_URL: "x" })).toBe(
      false
    );
    expect(isGoogleDirectModel("google/gemini-unknown", env)).toBe(false);
  });
});

describe("OpenRouter への切り替え", () => {
  it.each([400, 401, 402, 403, 429, 500])(
    "Google が %i を返したら、同じモデルを OpenRouter で呼ぶ",
    async (status) => {
      google.mockRejectedValue(apiError(status));
      expect(await ask(FLASH)).toBe("openrouter");
      expect(openrouter.mock.calls[0][0].model).toBe(FLASH);
      expect(errorSummary().groups.map((g) => g.code)).toEqual(["A7"]);
    }
  );

  it("空の返事のときも OpenRouter で呼ぶ", async () => {
    google.mockResolvedValue(reply(""));
    expect(await ask(FLASH)).toBe("openrouter");
  });

  it("残高切れのあとは 10 分間 Google を呼ばず、過ぎたらまた試す", async () => {
    vi.useFakeTimers();
    google.mockRejectedValueOnce(apiError(402));
    await ask(FLASH);
    await ask(FLASH);
    expect(google).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(10 * 60 * 1000);
    expect(await ask(FLASH)).toBe("google");
  });

  it.each([429, 503])(
    "混雑（%i）のあとは、そのモデルだけ 1 分休む",
    async (status) => {
      vi.useFakeTimers();
      google.mockRejectedValueOnce(apiError(status));
      expect(await ask(FLASH)).toBe("openrouter");
      expect(await ask(FLASH)).toBe("openrouter");
      expect(await ask("google/gemini-3.5-flash-lite")).toBe("google");
      vi.advanceTimersByTime(60 * 1000);
      expect(await ask(FLASH)).toBe("google");
    }
  );

  it("制限時間が無くても、Google を待ち続けない", async () => {
    vi.useFakeTimers();
    google.mockImplementation(() => new Promise(() => {}));
    const startedAt = Date.now();
    const result = ask(FLASH);
    await vi.advanceTimersByTimeAsync(45 * 1000);
    expect(await result).toBe("openrouter");
    expect(Date.now() - startedAt).toBe(45 * 1000);
    expect(await ask(FLASH)).toBe("openrouter");
    expect(google).toHaveBeenCalledTimes(1);
  });

  it("制限時間があるときは、Google を半分で打ち切って OpenRouter の返事を返す", async () => {
    vi.useFakeTimers();
    google.mockImplementation(() => new Promise(() => {}));
    const startedAt = Date.now();
    const result = ask(FLASH, { retryWithinMs: 20000, timeoutMs: 25000 });
    await vi.advanceTimersByTimeAsync(12500);
    expect(await result).toBe("openrouter");
    expect(Date.now() - startedAt).toBe(12500);
    expect(google.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it("接続テストは、どちらを使ったかを返す", async () => {
    expect((await probeModel(FLASH)).provider).toBe("google-direct");
    google.mockRejectedValue(apiError(500));
    expect((await probeModel(FLASH)).provider).toBeNull();
  });
});

describe("費用の計算", () => {
  const usage = {
    prompt_tokens: 1_000_000,
    completion_tokens: 200_000,
    total_tokens: 2_000_000, // 思考 80 万トークンを含む
  };
  const at = (day) => Date.parse(`${day}T12:00:00Z`);

  it("思考の分も出力として数え、値上げの日から新しい料金にする", () => {
    expect(googleCost(FLASH, usage, at("2026-12-31"))).toBeCloseTo(4.5);
    expect(googleCost(FLASH, usage, at("2027-01-01"))).toBeCloseTo(9);
  });

  it("使い回された入力は安く数える", () => {
    const cached = {
      ...usage,
      prompt_tokens_details: { cached_tokens: 1_000_000 },
    };
    expect(googleCost(FLASH, cached, at("2026-12-31"))).toBeCloseTo(3.825);
  });

  it("使用量が分からなければ null", () => {
    expect(googleCost(FLASH, {})).toBeNull();
  });
});

it("Google には system の文を 1 つにまとめて送り、会話の順番は変えない", async () => {
  await callLLM(
    [
      { role: "system", content: "話し方" },
      { role: "system", content: "参考の意見" },
      { role: "user", content: "a" },
      { role: "assistant", content: "b" },
      { role: "user", content: "c" },
    ],
    false,
    FLASH
  );
  expect(google.mock.calls[0][0].messages).toEqual([
    { role: "system", content: "話し方\n\n参考の意見" },
    { role: "user", content: "a" },
    { role: "assistant", content: "b" },
    { role: "user", content: "c" },
  ]);
});
