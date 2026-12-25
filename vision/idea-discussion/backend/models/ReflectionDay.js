// [tahashika] 参加者のボタンで作り直した論点の数を、日本時間の 1 日ごとに数える（上流には無い追加）
import mongoose from "mongoose";

const reflectionDaySchema = new mongoose.Schema({
  day: { type: String, required: true, unique: true }, // 例: 2026-12-25
  count: { type: Number, default: 0 },
});

export default mongoose.model("ReflectionDay", reflectionDaySchema);
