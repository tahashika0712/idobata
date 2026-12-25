import express from "express";
import {
  getThreadByUserAndQuestion,
  getThreadByUserAndTheme,
  getThreadExtractionsByTheme,
  getThreadMessagesByTheme,
  handleNewMessageByTheme,
} from "../controllers/chatController.js";
import {
  getReflection,
  postReflection,
} from "../controllers/reflectionController.js"; // [tahashika]
import { createChatLimiters } from "../middleware/rateLimit.js";

const router = express.Router({ mergeParams: true });

// AI を呼ぶので回数を制限する
router.post("/messages", ...createChatLimiters(), handleNewMessageByTheme);

router.get("/threads/:threadId/extractions", getThreadExtractionsByTheme);

router.get("/threads/:threadId/messages", getThreadMessagesByTheme);

// 既存のエンドポイント: theme IDとuser IDでスレッドを取得 (theme-level chats)
router.get("/thread", getThreadByUserAndTheme);

// 新しいエンドポイント: question IDとuser IDでスレッドを取得 (question-specific chats)
router.get("/thread-by-question", getThreadByUserAndQuestion);

// [tahashika] 自分の意見をレポートに反映するボタン
router.get("/reflection", getReflection);
router.post("/reflection", postReflection);

export default router;
