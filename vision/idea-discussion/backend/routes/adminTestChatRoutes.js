// [tahashika] 管理画面用テストチャットのルート（上流には無い追加）。管理者ログイン必須。
import express from "express";
import {
  testChatDefaults,
  testChatPersona,
  testChatReply,
} from "../controllers/adminTestChatController.js";
import { admin, protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(protect, admin);
router.get("/defaults", testChatDefaults);
router.post("/reply", testChatReply);
router.post("/persona", testChatPersona);

export default router;
