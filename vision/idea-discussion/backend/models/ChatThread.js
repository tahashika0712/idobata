import mongoose from "mongoose";

// [tahashika] 「寄せられた意見」への反応で始めた発言の、起点の意見（services/opinionOrigin.js）
const originSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ["problem", "solution"], required: true },
    id: { type: mongoose.Schema.Types.ObjectId, required: true },
    reaction: { type: String, enum: ["agree", "differ"], required: true },
    statement: { type: String, required: true },
  },
  { _id: false }
);

const messageSchema = new mongoose.Schema(
  {
    role: {
      type: String,
      enum: ["user", "assistant"],
      required: true,
    },
    content: {
      type: String,
      required: true,
    },
    timestamp: {
      type: Date,
      default: Date.now,
    },
    origin: { type: originSchema, required: false }, // [tahashika]
  },
  { _id: false }
); // Don't create separate _id for subdocuments

const chatThreadSchema = new mongoose.Schema(
  {
    userId: {
      type: String,
      required: true,
      index: true, // Index userId for faster lookups
    },
    messages: [messageSchema],
    extractedProblemIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Problem", // Reference to the Problem model
      },
    ],
    extractedSolutionIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Solution", // Reference to the Solution model
      },
    ],
    themeId: {
      // 追加：所属するテーマのID
      type: mongoose.Schema.Types.ObjectId,
      ref: "Theme",
      required: true,
    },
    questionId: {
      // 追加：特定の質問に関連するスレッドかどうか
      type: mongoose.Schema.Types.ObjectId,
      ref: "SharpQuestion",
      required: false,
      index: true, // Index questionId for faster lookups
    },
  },
  { timestamps: true }
); // Adds createdAt and updatedAt automatically

const ChatThread = mongoose.model("ChatThread", chatThreadSchema);

export default ChatThread;
