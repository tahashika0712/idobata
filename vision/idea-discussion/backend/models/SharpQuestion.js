import mongoose from "mongoose";

const sharpQuestionSchema = new mongoose.Schema(
  {
    questionText: {
      // "How might we..." 形式の重要論点
      type: String,
      required: true,
    },
    tagLine: {
      type: String,
      required: false,
    },
    emoji: { type: String }, // [tahashika] カードに添える絵文字（services/opinionEmoji.js）
    tags: {
      type: [String],
      default: [],
    },
    sourceProblemIds: [
      {
        // (任意) この重要論点の生成に使用された `problems` のIDリスト
        type: mongoose.Schema.Types.ObjectId,
        ref: "Problem",
      },
    ],
    themeId: {
      // 追加：所属するテーマのID
      type: mongoose.Schema.Types.ObjectId,
      ref: "Theme",
      required: true,
    },
    // [tahashika] 参加者に見せなくした日時。null・項目なしは表示中（models/questionVisibility.js）
    hiddenAt: {
      type: Date,
      default: null,
    },
    clusteringResults: {
      type: Map,
      of: Object,
      default: {},
    },
  },
  { timestamps: true }
); // createdAt, updatedAt を自動追加 (todo.md指示)

const SharpQuestion = mongoose.model("SharpQuestion", sharpQuestionSchema);

export default SharpQuestion;
