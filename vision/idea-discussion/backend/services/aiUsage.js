// [tahashika] AI の費用の記録（上流には無い追加）
// 金額は、OpenRouter が応答ごとに返す実際の請求額（usage.cost）をそのまま残す。
// Google に直接つないだ分は金額が返らないので、料金表から計算した額（services/googleDirect.js）を残す。
import { AsyncLocalStorage } from "node:async_hooks";
import mongoose from "mongoose";
import AiUsage from "../models/AiUsage.js";

// 表示名は vision/admin/src/pages/AiUsage.tsx と揃えること
export const PURPOSES = [
  "chat",
  "extraction",
  "linking",
  "questions",
  "report",
  "debate",
  "visual",
  "digest",
  "policy",
  "test",
  "other",
];

const currentRun = new AsyncLocalStorage();

/** この中で呼んだ AI の費用を、参加者のボタンによる 1 回（ReflectionRun）の分として記録する */
export const withReflectionRun = (runId, run) => currentRun.run(runId, run);

/** 用途が指定されていないときは、モデルの役割（"@chat" など）から決める。モデル ID の直接指定はテスト */
export function purposeOf(model, purpose) {
  if (PURPOSES.includes(purpose)) return purpose;
  if (typeof model !== "string" || !model.startsWith("@")) return "test";
  const role = model.slice(1);
  return PURPOSES.includes(role) ? role : "other";
}

/** 記録に失敗しても、AI の処理そのものは止めない */
export async function recordAiUsage({ purpose, model, usage, provider }) {
  if (mongoose.connection.readyState !== 1) return;
  try {
    const cost = usage?.cost;
    await AiUsage.create({
      purpose,
      model,
      direct: provider === "google-direct",
      cost: Number.isFinite(cost) ? cost : null,
      runId: currentRun.getStore() ?? null,
    });
  } catch (error) {
    console.error("[AiUsage] failed to record:", error.message);
  }
}
