// [tahashika] 管理画面「重要論点」のルート（上流には無い追加）。管理者ログイン必須。
import express from "express";
import {
  listQuestions,
  setQuestionHidden,
} from "../controllers/adminQuestionController.js";
import { admin, protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(protect, admin);
router.get("/:themeId", listQuestions);
router.patch("/:themeId/:questionId", setQuestionHidden);

export default router;
