// [tahashika] 管理画面から選べる AI モデル設定（上流には無い追加）。サイト全体で 1 件だけ持つ。
// 空欄の項目は .env の LLM_MODEL / LLM_LINKING_MODEL / LLM_PRO_MODEL / LLM_VISUAL_MODEL を使う。
import mongoose from "mongoose";

const roleSchema = new mongoose.Schema(
  {
    model: { type: String, default: "" }, // 空 = .env の値
    reasoning: { type: String, default: "" }, // "" = モデル任せ / "low" / "medium" / "high"
  },
  { _id: false }
);

const aiModelSettingSchema = new mongoose.Schema(
  {
    key: { type: String, default: "global", unique: true },
    chat: { type: roleSchema, default: () => ({}) },
    extraction: { type: roleSchema, default: () => ({}) },
    linking: { type: roleSchema, default: () => ({}) },
    pro: { type: roleSchema, default: () => ({}) },
    visual: { type: roleSchema, default: () => ({}) },
  },
  { timestamps: true }
);

const AiModelSetting = mongoose.model("AiModelSetting", aiModelSettingSchema);

export default AiModelSetting;
