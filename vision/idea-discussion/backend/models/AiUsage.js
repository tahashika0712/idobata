// [tahashika] AI の呼び出し 1 回ごとの費用の記録（上流には無い追加）。会話の内容や利用者 ID は残さない
import mongoose from "mongoose";

const aiUsageSchema = new mongoose.Schema({
  at: { type: Date, default: Date.now, index: true },
  purpose: { type: String, required: true }, // 種類は services/aiUsage.js の PURPOSES
  runId: { type: mongoose.Schema.Types.ObjectId, default: null }, // 参加者のボタンから始まった分だけ（ReflectionRun）
  model: String,
  direct: { type: Boolean, default: false }, // Google に直接つないだ分（cost は料金表からの計算）
  cost: { type: Number, default: null }, // USD。送り先が金額を返さなければ null
});

export default mongoose.model("AiUsage", aiUsageSchema);
