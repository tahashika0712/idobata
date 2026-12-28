import dotenv from "dotenv";
import mongoose from "mongoose";
import OpenAI from "openai";
import AiModelSetting from "../models/AiModelSetting.js"; // [tahashika]
import { purposeOf, recordAiUsage } from "./aiUsage.js"; // [tahashika]
import { llmErrorCode, recordError } from "./errorLog.js"; // [tahashika]
import {
  getGoogleClient,
  googleCost,
  googleTimeout,
  isGoogleDirectModel,
  isModelPaused,
  pauseGoogleAfter,
  toGoogleOptions,
} from "./googleDirect.js"; // [tahashika]

// dotenv is loaded in server.js, no need to load it again here.

dotenv.config({ override: true }); // Load environment variables from .env file

// LLM の送り先。既定は OpenRouter。OpenAI 互換の API（Azure OpenAI の v1 API、
// 組織の LLM ゲートウェイ、LiteLLM など）なら、LLM_BASE_URL と LLM_API_KEY で替えられる。
const DEFAULT_LLM_BASE_URL = "https://openrouter.ai/api/v1";

/**
 * 環境変数から、OpenAI クライアントに渡す送り先とキーを決める
 * @param {Record<string, string | undefined>} env - 環境変数（既定は process.env）
 * @returns {{ baseURL: string, apiKey: string | undefined }}
 */
function getLLMClientOptions(env = process.env) {
  return {
    baseURL: env.LLM_BASE_URL || DEFAULT_LLM_BASE_URL,
    apiKey: env.LLM_API_KEY || env.OPENROUTER_API_KEY,
  };
}

const clientOptions = getLLMClientOptions();
const openai = new OpenAI({
  baseURL: clientOptions.baseURL,
  apiKey: clientOptions.apiKey || "mock-api-key",
  maxRetries: 0, // [tahashika] 再試行は callLLM 側でまとめて行う（402 も対象にするため）
});

// Model IDs are configurable via environment variables so they can be swapped
// without code changes when a provider deprecates a model.
const ENV_DEFAULT_LLM_MODEL =
  process.env.LLM_MODEL || "google/gemini-3.8-flash";
const ENV_PRO_LLM_MODEL =
  process.env.LLM_PRO_MODEL || "google/gemini-3.8-flash";
const ENV_VISUAL_LLM_MODEL =
  process.env.LLM_VISUAL_MODEL || "google/gemini-3.8-flash";
// [tahashika] 紐付け（意見と論点の関係判定）用。判定だけなので安いモデルで十分（2026-12-18 に比較検証）
const ENV_LINKING_LLM_MODEL =
  process.env.LLM_LINKING_MODEL ||
  (process.env.GEMINI_API_KEY
    ? "google/gemini-3.5-flash-lite" // Google のクレジットで払えるもの
    : "anthropic/claude-haiku-5.5");

// [tahashika] 管理画面の「AI モデル設定」で用途ごとにモデルを切り替えられるようにする。
// 呼び出し側は実際のモデル ID の代わりに "@用途" を渡し、呼び出しのたびに設定から解決する。
//   @chat       … 参加者とのチャットの返答
//   @extraction … 会話からの課題・解決策の抽出（上流で model 省略時の既定）
//   @linking    … 意見と重要論点の紐付け（関係があるかの判定）
//   @pro        … 重要論点の生成、レポート、ダイジェスト、政策案、対立点分析
//   @visual     … ビジュアルレポート（図解）
const DEFAULT_LLM_MODEL = "@extraction";
const PRO_LLM_MODEL = "@pro";
const VISUAL_LLM_MODEL = "@visual";
const CHAT_LLM_MODEL = "@chat";
const LINKING_LLM_MODEL = "@linking";

const ENV_ROLE_MODELS = {
  chat: ENV_DEFAULT_LLM_MODEL,
  extraction: ENV_DEFAULT_LLM_MODEL,
  linking: ENV_LINKING_LLM_MODEL,
  pro: ENV_PRO_LLM_MODEL,
  visual: ENV_VISUAL_LLM_MODEL,
};
const REASONING_EFFORTS = ["low", "medium", "high"];

// [tahashika] 出力の上限（max_tokens）。OpenRouter は「上限まで出力された場合の料金」を呼び出しごとに
// 先に確保するため、上限を付けないと（Gemini 3.8 Flash で 65,536 トークン分 ≒ $0.27/回）同時実行時に
// API キーの利用上限を超えて 402 で断られる。2026-12-18 の実測の最大出力：チャット・抽出・紐付け 1,391、
// レポート・図解 14,823 トークン。それぞれ十分な余裕を持たせた値にする。
const ROLE_MAX_TOKENS = {
  chat: 8192,
  extraction: 8192,
  linking: 4096, // 出力は短い JSON（理由 1〜2 文）だけ
  pro: 32000,
  visual: 32000,
};
const DEFAULT_MAX_TOKENS = 8192; // モデル ID を直接指定した呼び出し（テストチャット等）

// [tahashika] 一時的なエラーは少し待って自動で再試行する（失敗した抽出・紐付けは上流では再実行されないため）
const RETRY_DELAYS_MS = [2000, 5000, 10000, 20000, 40000];

/** 再試行すべきエラーか：402（同時実行による料金枠の一時超過）・408・409・429・5xx・通信エラー */
function isRetryableLLMError(error) {
  const status = error?.status;
  if (status === undefined || status === null) {
    // ステータスなし = 通信エラーやタイムアウト（空の応答などアプリ側の例外は除く）
    return (
      error?.name === "APIConnectionError" ||
      error?.name === "APIConnectionTimeoutError" ||
      /ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|fetch failed/i.test(
        String(error?.message || "")
      )
    );
  }
  return [402, 408, 409, 429].includes(status) || status >= 500;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 1 回の呼び出しを timeoutMs で打ち切る。SDK の timeout は応答ヘッダが届くまでしか見ないため、
 * 本文を受け取り終わるまでを自分で計る。
 */
async function createCompletionWithin(client, options, timeoutMs) {
  if (!Number.isFinite(timeoutMs)) {
    return client.chat.completions.create(options);
  }
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => {
        reject(new Error("AI did not respond within the time limit."));
        controller.abort();
      },
      Math.max(0, timeoutMs)
    );
  });
  try {
    return await Promise.race([
      client.chat.completions.create(options, { signal: controller.signal }),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * [tahashika] Gemini は Google に直接つなぎ、使えなければ null を返す（呼び出し側が OpenRouter を使う）
 */
async function tryGoogleDirect(options, timeoutMs) {
  if (!isGoogleDirectModel(options.model) || isModelPaused(options.model)) {
    return null;
  }
  try {
    const completion = await createCompletionWithin(
      getGoogleClient(),
      toGoogleOptions(options),
      googleTimeout(options.max_tokens, timeoutMs)
    );
    if (!completion.choices?.[0]?.message?.content) {
      throw new Error("LLM returned empty content.");
    }
    return {
      ...completion,
      provider: "google-direct",
      usage: {
        ...completion.usage,
        cost: googleCost(options.model, completion.usage),
      },
    };
  } catch (error) {
    pauseGoogleAfter(error, options.model);
    console.warn(
      `[llmService] Google direct failed, using OpenRouter (model ${options.model}): ${error?.status || ""} ${String(error?.message || error).slice(0, 160)}`
    );
    recordError({
      code: "A7",
      where: "Google への直接接続",
      detail: `${error?.status || ""} ${error?.message || error}`.trim(),
    });
    return null;
  }
}

// retryWithinMs：この時間を超える再試行はしない（参加者を待たせるチャット用）
// timeoutMs：再試行も含めた全体の制限時間。過ぎたら応答を待たずにエラーにする
async function createCompletionWithRetry(
  options,
  {
    retryWithinMs = Number.POSITIVE_INFINITY,
    timeoutMs = Number.POSITIVE_INFINITY,
  } = {}
) {
  const startedAt = Date.now();
  const direct = await tryGoogleDirect(options, timeoutMs); // [tahashika]
  if (direct) return direct;
  for (let attempt = 0; ; attempt++) {
    try {
      return await createCompletionWithin(
        openai,
        options,
        timeoutMs - (Date.now() - startedAt)
      );
    } catch (error) {
      if (attempt >= RETRY_DELAYS_MS.length || !isRetryableLLMError(error)) {
        throw error;
      }
      const wait = RETRY_DELAYS_MS[attempt] + Math.floor(Math.random() * 1000);
      if (Date.now() - startedAt + wait > Math.min(retryWithinMs, timeoutMs)) {
        throw error;
      }
      console.warn(
        `[llmService] Retry ${attempt + 1}/${RETRY_DELAYS_MS.length} in ${wait}ms (model ${options.model}): ${error?.status || ""} ${String(error?.message || error).slice(0, 160)}`
      );
      await sleep(wait);
    }
  }
}

let settingsCache = null;
let settingsCacheAt = 0;
const SETTINGS_TTL_MS = 30 * 1000;

function clearModelSettingsCache() {
  settingsCache = null;
  settingsCacheAt = 0;
}

async function loadModelSettings() {
  if (settingsCache && Date.now() - settingsCacheAt < SETTINGS_TTL_MS) {
    return settingsCache;
  }
  // DB 未接続（テストやスクリプト）のときは .env の値だけを使う
  if (mongoose.connection.readyState !== 1) return {};
  try {
    settingsCache =
      (await AiModelSetting.findOne({ key: "global" }).lean()) || {};
    settingsCacheAt = Date.now();
  } catch (error) {
    console.error("[llmService] Failed to load AI model settings:", error);
    return settingsCache || {};
  }
  return settingsCache;
}

/** "@用途" を { model, reasoning, maxTokens } に解決する。モデル ID が直接渡されたらそのまま使う。 */
async function resolveModel(model, reasoningOverride) {
  let resolved = { model, reasoning: "", maxTokens: DEFAULT_MAX_TOKENS };
  if (typeof model === "string" && model.startsWith("@")) {
    const role = model.slice(1);
    const settings = await loadModelSettings();
    const r = settings[role] || {};
    resolved = {
      model: r.model || ENV_ROLE_MODELS[role] || ENV_DEFAULT_LLM_MODEL,
      reasoning: r.reasoning || "",
      maxTokens: ROLE_MAX_TOKENS[role] || DEFAULT_MAX_TOKENS,
    };
  }
  if (reasoningOverride !== undefined) resolved.reasoning = reasoningOverride;
  if (!REASONING_EFFORTS.includes(resolved.reasoning)) resolved.reasoning = "";
  return resolved;
}

/**
 * LLM の返した JSON を読む。長い出力で、末尾に余分な "}" が 1 つ付くことがあるので、
 * そのまま読めないときだけ、それを外して読み直す
 * @param {string} jsonString
 * @returns {Object}
 */
function parseLLMJson(jsonString) {
  try {
    return JSON.parse(jsonString);
  } catch (error) {
    const trimmed = jsonString.replace(/\}\s*$/, "");
    if (trimmed === jsonString) throw error;
    try {
      return JSON.parse(trimmed);
    } catch {
      throw error; // 元のエラーの方が原因が分かる
    }
  }
}

/**
 * Call an LLM model via an OpenAI-compatible API (OpenRouter by default, see LLM_BASE_URL)
 * @param {Array} messages - Array of message objects with role and content properties
 * @param {boolean} jsonOutput - Whether to request JSON output from the LLM
 * @param {string} model - The model ID, or a role such as "@chat" / "@pro" resolved from the admin settings
 * @param {Object} [opts] - [tahashika] { reasoning: ""|"low"|"medium"|"high" } to override the setting, { retryWithinMs } to stop retrying early, { timeoutMs } to limit the whole call including retries, { purpose } for the cost record (services/aiUsage.js)
 * @returns {string|Object} - Returns parsed JSON object if jsonOutput=true, otherwise string content
 */
async function callLLM(
  messages,
  jsonOutput = false,
  model = DEFAULT_LLM_MODEL,
  opts = {}
) {
  const resolved = await resolveModel(model, opts.reasoning);
  const options = {
    model: resolved.model,
    messages: messages,
    max_tokens: resolved.maxTokens, // [tahashika]
  };
  if (resolved.reasoning) {
    options.reasoning = { effort: resolved.reasoning };
  }
  if (jsonOutput) {
    options.response_format = { type: "json_object" };
    // Ensure the last message prompts for JSON output explicitly
    if (messages.length > 0 && messages[messages.length - 1].role === "user") {
      messages[messages.length - 1].content +=
        "\n\nPlease respond ONLY in JSON format.";
    }
  }

  console.log("Calling LLM with options:", JSON.stringify(options, null, 2)); // Log request details

  try {
    const completion = await createCompletionWithRetry(options, opts); // [tahashika] 一時的なエラーは再試行
    // [tahashika] 応答の中身が使えなくても料金はかかるので、ここで記録する
    recordAiUsage({
      purpose: purposeOf(model, opts.purpose),
      model: resolved.model,
      usage: completion.usage,
      provider: completion.provider,
    });
    console.log("LLM Response:", JSON.stringify(completion, null, 2)); // Log full response
    const content = completion.choices[0].message?.content;
    // [tahashika] 出力上限で途中で切れた場合は分かるように警告を残す
    if (completion.choices[0].finish_reason === "length") {
      console.warn(
        `[llmService] Output hit max_tokens (${options.max_tokens}) for model ${options.model}`
      );
    }

    if (!content) {
      console.error("LLM returned empty content.");
      throw new Error("LLM returned empty content.");
    }

    if (jsonOutput) {
      try {
        let jsonString = content;

        // First attempt: Check for ```json ... ``` blocks
        const jsonMatch = content.match(/```json\s*([\s\S]*?)\s*```/);
        if (jsonMatch) {
          jsonString = jsonMatch[1];
          console.log("Found JSON in ```json``` block");
        } else {
          // Second attempt: Check for general ``` ... ``` blocks
          const codeBlockMatch = content.match(/```\s*([\s\S]*?)\s*```/);
          if (codeBlockMatch) {
            jsonString = codeBlockMatch[1];
            console.log("Found JSON in general ``` code block");
          }
        }

        // Try to parse the extracted or raw content
        return parseLLMJson(jsonString);
      } catch (e) {
        console.error("Failed to parse LLM JSON response:", content, e);
        // Return the raw content if JSON parsing fails, maybe it's just text
        // Or throw a specific error if JSON is strictly required
        throw new Error(
          `LLM did not return valid JSON. Raw response: ${content}`
        );
      }
    }
    return content;
  } catch (error) {
    console.error(`Error calling LLM (${clientOptions.baseURL}):`, error);
    // [tahashika] エラーコードを付ける。チャットの分は応答を返すときに記録される（middleware/errorCodes.js）
    error.errorCode = llmErrorCode(error);
    if (model !== CHAT_LLM_MODEL) {
      const where = {
        [DEFAULT_LLM_MODEL]: "意見の抽出",
        [LINKING_LLM_MODEL]: "意見と論点の紐付け",
        [PRO_LLM_MODEL]: "レポートなどの生成",
        [VISUAL_LLM_MODEL]: "図解の生成",
      }[model];
      if (where) {
        recordError({ code: error.errorCode, where, detail: error.message });
      }
    }
    // Implement retry logic if needed
    throw error;
  }
}

// Simple test function
async function testLLM(model) {
  console.log("Testing LLM connection...");
  if (!getLLMClientOptions().apiKey) {
    console.error(
      "LLM_API_KEY or OPENROUTER_API_KEY not found in environment variables. Make sure .env is loaded correctly from the project root."
    );
    return;
  }
  try {
    const response = await callLLM(
      [{ role: "user", content: "Hello!" }],
      false,
      model
    );
    console.log(`LLM Test Response (${model || "default model"}):`);
    console.log(response);
    return response;
  } catch (error) {
    console.error("LLM Test Failed:", error);
    throw error;
  }
}

// [tahashika] 管理画面の「接続テスト」用。応答時間と使用量も返す
async function probeModel(model, reasoning = "") {
  const options = {
    model,
    messages: [
      {
        role: "user",
        content:
          "あなたは市民の意見を聞くチャットの聞き役です。「最近、近所の公園が古くなってきた気がします」という発言に、2文以内で共感と質問を返してください。",
      },
    ],
    max_tokens: DEFAULT_MAX_TOKENS,
  };
  if (REASONING_EFFORTS.includes(reasoning)) {
    options.reasoning = { effort: reasoning };
  }
  const started = Date.now();
  const completion =
    (await tryGoogleDirect(options, Number.POSITIVE_INFINITY)) ??
    (await openai.chat.completions.create(options));
  recordAiUsage({
    purpose: "test",
    model,
    usage: completion.usage,
    provider: completion.provider,
  });
  return {
    seconds: (Date.now() - started) / 1000,
    content: completion.choices[0]?.message?.content || "",
    usage: completion.usage || null,
    provider: completion.provider || null,
  };
}

export {
  callLLM,
  getLLMClientOptions,
  DEFAULT_LLM_BASE_URL,
  testLLM,
  DEFAULT_LLM_MODEL,
  PRO_LLM_MODEL,
  VISUAL_LLM_MODEL,
  // [tahashika]
  CHAT_LLM_MODEL,
  LINKING_LLM_MODEL,
  ENV_ROLE_MODELS,
  REASONING_EFFORTS,
  clearModelSettingsCache,
  probeModel,
  resolveModel,
  isRetryableLLMError,
  ROLE_MAX_TOKENS,
};
