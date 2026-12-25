// [tahashika] 参加者の「自分の意見をレポートに反映する」ボタンの API（上流には無い追加）
import mongoose from "mongoose";
import {
  getReflectionStatus,
  startReflection,
} from "../services/reflection.js";

const handle = (action, userIdOf) => async (req, res) => {
  const { themeId } = req.params;
  const userId = userIdOf(req);
  if (
    !mongoose.Types.ObjectId.isValid(themeId) ||
    typeof userId !== "string" ||
    !userId
  ) {
    return res.status(400).json({ error: "指定が正しくありません" });
  }
  try {
    res.set("Cache-Control", "no-store");
    return res.status(200).json(await action(themeId, userId));
  } catch (error) {
    console.error("[Reflection] request failed:", error);
    return res
      .status(500)
      .json({ error: "レポートの更新を確認できませんでした" });
  }
};

// GET /api/themes/:themeId/chat/reflection?userId=
export const getReflection = handle(
  getReflectionStatus,
  (req) => req.query.userId
);

// POST /api/themes/:themeId/chat/reflection  { userId }
export const postReflection = handle(
  startReflection,
  (req) => req.body?.userId
);
