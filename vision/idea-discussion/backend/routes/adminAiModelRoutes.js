// [tahashika] 管理画面「AI モデル設定」のルート（上流には無い追加）。管理者ログイン必須。
import express from "express";
import {
  getAiModelCatalog,
  getAiModels,
  testAiModel,
  updateAiModels,
} from "../controllers/adminAiModelController.js";
import { admin, protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(protect, admin);
router.get("/", getAiModels);
router.put("/", updateAiModels);
router.get("/catalog", getAiModelCatalog);
router.post("/test", testAiModel);

export default router;
