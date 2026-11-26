import mongoose from "mongoose";

/**
 * VRChat 連携用: テーマごとの参加者の最新の立ち位置。
 * GET /api/vrc/world-state で公開されるため、個人情報（userId 以外の識別子・メール等）は保存しないこと。
 * userId は内部の突き合わせ用で、API レスポンスには含めない。
 */
const vrcParticipantStateSchema = new mongoose.Schema(
  {
    themeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Theme",
      required: true,
      index: true,
    },
    userId: { type: String, required: true },
    vrcDisplayName: { type: String, required: true, maxlength: 64 },
    stanceLabel: { type: String, default: "", maxlength: 15 },
    shortSummary: { type: String, default: "", maxlength: 60 },
    posX: { type: Number, default: 0, min: -1, max: 1 },
    posY: { type: Number, default: 0, min: -0.5, max: 0.5 },
    posZ: { type: Number, default: 0, min: -1, max: 1 },
    confidence: { type: Number, default: 0.5, min: 0, max: 1 },
    messageCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

vrcParticipantStateSchema.index({ themeId: 1, userId: 1 }, { unique: true });
vrcParticipantStateSchema.index({ themeId: 1, updatedAt: -1 });

const VrcParticipantState = mongoose.model(
  "VrcParticipantState",
  vrcParticipantStateSchema
);

export default VrcParticipantState;
