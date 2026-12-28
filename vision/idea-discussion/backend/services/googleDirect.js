// [tahashika] Google の Gemini API への直接接続（上流には無い追加）
// GEMINI_API_KEY があるとき、Gemini のモデルだけを OpenRouter を通さずに呼ぶ。
// Google Cloud のクレジットは、直接つないだ分にしか使えないため。
// 使えないときは、呼び出し側（llmService.js）が OpenRouter に切り替える。
import OpenAI from "openai";

const GOOGLE_BASE_URL =
  "https://generativelanguage.googleapis.com/v1beta/openai/";
const PREFIX = "google/";
const MINUTE = 60 * 1000;

// 100 万トークンあたりの USD（https://ai.google.dev/gemini-api/docs/pricing 、2026-12-28 に確認）。
// Google は応答に金額を付けないので、ここから費用を計算する。ここに無いモデルは直接つながない。
const PRICES = {
  "gemini-3.8-flash": [
    { from: "2026-01-01T00:00:00Z", input: 0.75, cached: 0.075, output: 3.75 },
    { from: "2027-01-01T00:00:00Z", input: 1.5, cached: 0.15, output: 7.5 },
  ],
  "gemini-3.5-flash-lite": [
    { from: "2026-01-01T00:00:00Z", input: 0.3, cached: 0.03, output: 2.5 },
  ],
};

let client = null;
let clientKey = "";
let pausedUntil = 0;

/** OpenRouter 形式のモデル ID（google/…）が、直接つなぐ対象か */
export function isGoogleDirectModel(model, env = process.env) {
  return (
    Boolean(env.GEMINI_API_KEY) &&
    !env.LLM_BASE_URL && // 送り先を自分で決めている構成では使わない
    typeof model === "string" &&
    model.startsWith(PREFIX) &&
    Object.hasOwn(PRICES, model.slice(PREFIX.length))
  );
}

/** Google に直接つなぐ構成か */
export const isGoogleDirectEnabled = (env = process.env) =>
  isGoogleDirectModel(`${PREFIX}gemini-3.8-flash`, env);

export const isGooglePaused = (now = Date.now()) => now < pausedUntil;

export function getGoogleClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!client || clientKey !== apiKey) {
    client = new OpenAI({ baseURL: GOOGLE_BASE_URL, apiKey, maxRetries: 0 });
    clientKey = apiKey;
  }
  return client;
}

/** OpenRouter 向けの指定を、Google の OpenAI 互換 API 向けに直す */
export function toGoogleOptions({ model, reasoning, ...rest }) {
  return {
    ...rest,
    model: model.slice(PREFIX.length),
    ...(reasoning?.effort && { reasoning_effort: reasoning.effort }),
  };
}

/** 費用（USD）の計算。思考の分が completion_tokens に入らないことがあるので、合計から求める */
export function googleCost(model, usage, now = Date.now()) {
  const input = usage?.prompt_tokens;
  if (!Number.isFinite(input)) return null;
  const price = PRICES[model.slice(PREFIX.length)]?.findLast(
    (p) => now >= Date.parse(p.from)
  );
  if (!price) return null;
  const output = Math.max(
    usage.completion_tokens || 0,
    (usage.total_tokens || 0) - input
  );
  const cached = Math.min(
    usage.prompt_tokens_details?.cached_tokens || 0,
    input
  );
  return (
    ((input - cached) * price.input +
      cached * price.cached +
      output * price.output) /
    1e6
  );
}

/**
 * 失敗したあと、しばらく Google を呼ばずに OpenRouter を使う。
 * 残高切れやキーの問題は、すぐには直らないので長めに休む
 */
export function pauseGoogleAfter(error, now = Date.now()) {
  const status = Number(error?.status) || 0;
  if ([401, 402, 403].includes(status)) pausedUntil = now + 10 * MINUTE;
  else if (status === 429) pausedUntil = now + MINUTE;
}

export function resetGoogleDirect() {
  client = null;
  pausedUntil = 0;
}
