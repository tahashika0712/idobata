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
const ALL = "*";
const pausedUntil = new Map(); // モデル ID（全部なら ALL）→ 再開する時刻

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

const isPausedAt = (key, now) => now < (pausedUntil.get(key) ?? 0);

/** そのモデルを、いま Google で呼ぶのを休んでいるか */
export const isModelPaused = (model, now = Date.now()) =>
  isPausedAt(ALL, now) || isPausedAt(model, now);

/** 休んでいるモデルが 1 つでもあるか（管理画面の表示用） */
export const isGooglePaused = (now = Date.now()) =>
  [...pausedUntil.keys()].some((key) => isPausedAt(key, now));

/**
 * Google の返事を待つ上限。混雑時は断られずに待たされ続けることがあるので、必ず区切る。
 * 全体の制限時間があるときは、OpenRouter に切り替える時間を残すため、その半分にする
 */
export const googleTimeout = (maxTokens, timeoutMs) =>
  Math.min(timeoutMs / 2, maxTokens > 8192 ? 3 * MINUTE : 45 * 1000);

export function getGoogleClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!client || clientKey !== apiKey) {
    client = new OpenAI({ baseURL: GOOGLE_BASE_URL, apiKey, maxRetries: 0 });
    clientKey = apiKey;
  }
  return client;
}

/** Google は system の文が複数あると最後の 1 つしか読まないので、先頭の 1 つにまとめる */
function mergeSystem(messages) {
  const system = messages.filter((m) => m.role === "system");
  if (system.length < 2) return messages;
  return [
    { role: "system", content: system.map((m) => m.content).join("\n\n") },
    ...messages.filter((m) => m.role !== "system"),
  ];
}

/** OpenRouter 向けの指定を、Google の OpenAI 互換 API 向けに直す */
export function toGoogleOptions({ model, reasoning, messages = [], ...rest }) {
  return {
    ...rest,
    messages: mergeSystem(messages),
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
 * 残高切れやキーの問題は、すぐには直らないので全部を長めに休む。混雑や時間切れは、そのモデルだけ短く休む
 */
export function pauseGoogleAfter(error, model, now = Date.now()) {
  const status = Number(error?.status) || 0;
  if ([401, 402, 403].includes(status)) pausedUntil.set(ALL, now + 10 * MINUTE);
  else if (
    status === 429 ||
    status >= 500 ||
    /time limit|timed out|connection/i.test(error?.message || "")
  )
    pausedUntil.set(model, now + MINUTE);
}

export function resetGoogleDirect() {
  client = null;
  pausedUntil.clear();
}
