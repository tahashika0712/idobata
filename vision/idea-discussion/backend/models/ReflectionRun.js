// [tahashika] 参加者のボタンによる作り直し 1 回ごとの記録（上流には無い追加）。誰が押したかは残さない
import mongoose from "mongoose";

const reflectionRunSchema = new mongoose.Schema({
  startedAt: { type: Date, default: Date.now, index: true },
  title: String, // 論点が消えても読めるように、名前を写しておく
  types: [String], // report / debate / visual
  state: {
    type: String,
    enum: ["running", "done", "failed"],
    default: "running",
  },
});

export default mongoose.model("ReflectionRun", reflectionRunSchema);
