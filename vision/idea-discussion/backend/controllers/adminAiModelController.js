// [tahashika] 管理画面「AI モデル設定」の API（上流には無い追加）
import AiModelSetting from "../models/AiModelSetting.js";
import { isGoogleDirectModel } from "../services/googleDirect.js";
import {
  ENV_ROLE_MODELS,
  REASONING_EFFORTS,
  clearModelSettingsCache,
  probeModel,
} from "../services/llmService.js";

export const ROLES = ["chat", "extraction", "linking", "pro", "visual"];

// 管理画面で選べるモデル（分かりやすさのため主要な 5 種類に絞る）。
// 増やす・入れ替えるときはここを編集する（ID は https://openrouter.ai/models で確認）。
export const CURATED_MODELS = [
  {
    id: "google/gemini-3.8-flash",
    label: "Gemini 3.8 Flash",
    vendor: "Google",
    note: "標準。速さと質のバランスが良い",
  },
  {
    id: "google/gemini-3.5-flash-lite",
    label: "Gemini 3.5 Flash Lite",
    vendor: "Google",
    note: "いちばん速くて安い。返答はやや単純",
  },
  {
    id: "anthropic/claude-haiku-5.5",
    label: "Claude Haiku 5.5",
    vendor: "Anthropic",
    note: "速くて安い。説明が長めになりがち",
  },
  {
    id: "anthropic/claude-sonnet-5.5",
    label: "Claude Sonnet 5.5",
    vendor: "Anthropic",
    note: "高品質。レポートや図解向き。料金は高め",
  },
  {
    id: "openai/gpt-6.2-sol",
    label: "GPT-6.2 Sol",
    vendor: "OpenAI（ChatGPT）",
    note: "ChatGPT の OpenAI 製。高品質。料金は高め",
  },
];

// OpenRouter のモデル一覧（料金つき）を 1 時間キャッシュする
let catalogCache = null;
let catalogAt = 0;
const CATALOG_TTL_MS = 60 * 60 * 1000;

export async function getCatalog() {
  if (catalogCache && Date.now() - catalogAt < CATALOG_TTL_MS) {
    return catalogCache;
  }
  const res = await fetch("https://openrouter.ai/api/v1/models", {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`OpenRouter models: HTTP ${res.status}`);
  const json = await res.json();
  catalogCache = (json.data || [])
    .filter(
      (m) =>
        !m.id.includes(":batch") &&
        (m.architecture?.output_modalities || ["text"]).includes("text")
    )
    .map((m) => ({
      id: m.id,
      name: m.name,
      created: m.created || 0,
      contextLength: m.context_length || null,
      // 100 万トークンあたりの USD
      inputPrice: Number(m.pricing?.prompt || 0) * 1e6,
      outputPrice: Number(m.pricing?.completion || 0) * 1e6,
      reasoning: (m.supported_parameters || []).includes("reasoning"),
    }))
    .sort((a, b) => b.created - a.created);
  catalogAt = Date.now();
  return catalogCache;
}

function sanitizeRole(input) {
  const model = typeof input?.model === "string" ? input.model.trim() : "";
  const reasoning =
    typeof input?.reasoning === "string" &&
    REASONING_EFFORTS.includes(input.reasoning)
      ? input.reasoning
      : "";
  return { model, reasoning };
}

/** 選べるモデル一覧（料金は OpenRouter から取得。取れなければ null） */
export async function getCuratedModels() {
  let catalog = [];
  try {
    catalog = await getCatalog();
  } catch (error) {
    console.warn("[AiModel] catalog unavailable:", error.message);
  }
  return CURATED_MODELS.map((m) => {
    const c = catalog.find((x) => x.id === m.id);
    return {
      ...m,
      available: catalog.length === 0 ? null : Boolean(c),
      inputPrice: c ? c.inputPrice : null,
      outputPrice: c ? c.outputPrice : null,
      reasoning: c ? c.reasoning : true,
      direct: isGoogleDirectModel(m.id), // Google に直接つなぐ（クレジットの対象）
    };
  });
}

/** 選べるモデル（CURATED_MODELS）に含まれるかを確かめる。問題なければ null。空欄（= .env の値）は可 */
export async function validateModelId(model) {
  if (model === "") return null;
  if (!CURATED_MODELS.some((m) => m.id === model)) {
    return "選べるモデルの一覧にないモデルです";
  }
  return null;
}

async function currentSettings() {
  const doc = await AiModelSetting.findOne({ key: "global" }).lean();
  const out = {};
  for (const role of ROLES) out[role] = sanitizeRole(doc?.[role]);
  return { settings: out, updatedAt: doc?.updatedAt || null };
}

/** GET /api/admin/ai-models */
export const getAiModels = async (req, res) => {
  try {
    const { settings, updatedAt } = await currentSettings();
    res.status(200).json({
      settings,
      envDefaults: ENV_ROLE_MODELS,
      reasoningOptions: REASONING_EFFORTS,
      updatedAt,
    });
  } catch (error) {
    console.error("[AiModel] get error:", error);
    res.status(500).json({ message: "設定の取得に失敗しました" });
  }
};

/** PUT /api/admin/ai-models  body: { chat:{model,reasoning}, extraction:{...}, pro:{...}, visual:{...} } */
export const updateAiModels = async (req, res) => {
  try {
    const update = {};
    for (const role of ROLES) {
      if (req.body?.[role] === undefined) continue;
      const r = sanitizeRole(req.body[role]);
      const problem = await validateModelId(r.model);
      if (problem) return res.status(400).json({ message: problem });
      update[role] = r;
    }
    await AiModelSetting.findOneAndUpdate(
      { key: "global" },
      { $set: update },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
    );
    clearModelSettingsCache();
    console.log("[AiModel] settings updated:", JSON.stringify(update));
    const { settings, updatedAt } = await currentSettings();
    res.status(200).json({
      settings,
      envDefaults: ENV_ROLE_MODELS,
      reasoningOptions: REASONING_EFFORTS,
      updatedAt,
    });
  } catch (error) {
    console.error("[AiModel] update error:", error);
    res.status(500).json({ message: "設定の保存に失敗しました" });
  }
};

/** GET /api/admin/ai-models/catalog */
export const getAiModelCatalog = async (req, res) => {
  try {
    res.status(200).json({ models: await getCuratedModels() });
  } catch (error) {
    console.error("[AiModel] catalog error:", error.message);
    res
      .status(502)
      .json({ message: "OpenRouter のモデル一覧を取得できませんでした" });
  }
};

/** POST /api/admin/ai-models/test  body: { model, reasoning } … 短い質問を 1 回投げて応答時間を測る */
export const testAiModel = async (req, res) => {
  const { model, reasoning } = sanitizeRole(req.body);
  if (!model)
    return res.status(400).json({ message: "モデルを指定してください" });
  const problem = await validateModelId(model);
  if (problem) return res.status(400).json({ message: problem });
  try {
    const r = await probeModel(model, reasoning);
    res.status(200).json({
      ok: true,
      seconds: r.seconds,
      reply: r.content,
      cost: r.usage?.cost ?? null,
      outputTokens: r.usage?.completion_tokens ?? null,
      reasoningTokens:
        r.usage?.completion_tokens_details?.reasoning_tokens ?? null,
      provider: r.provider,
    });
  } catch (error) {
    console.error("[AiModel] test error:", error.status, error.message);
    res.status(200).json({
      ok: false,
      message: `呼び出しに失敗しました (${error.status || "error"}): ${String(error.message).slice(0, 200)}`,
    });
  }
};
