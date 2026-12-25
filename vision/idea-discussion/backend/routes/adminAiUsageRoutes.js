// [tahashika] 管理画面「AI の利用と費用」のルート（上流には無い追加）。管理者ログイン必須。
import express from "express";
import { getAiUsage } from "../controllers/adminAiUsageController.js";
import { admin, protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(protect, admin);
router.get("/", getAiUsage);

export default router;
