import mongoose from "mongoose";

const reportExampleSchema = new mongoose.Schema(
  {
    questionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SharpQuestion",
      required: true,
    },
    introduction: {
      type: String,
      required: true,
    },
    issues: [
      {
        title: {
          type: String,
          required: true,
        },
        description: {
          type: String,
          required: true,
        },
      },
    ],
    // [tahashika] 作成に使った意見。あとから増えた意見を数えるために残す（項目が無ければ記録前のレポート）
    sourceProblemIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "Problem" }],
      default: undefined,
    },
    sourceSolutionIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "Solution" }],
      default: undefined,
    },
    version: {
      type: Number,
      required: true,
      default: 1,
    },
  },
  { timestamps: true }
); // createdAt, updatedAt を自動追加

const ReportExample = mongoose.model("ReportExample", reportExampleSchema);

export default ReportExample;
