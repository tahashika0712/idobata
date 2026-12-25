// [tahashika] 管理画面「公開・アクセス設定」のルート（上流には無い追加）。管理者ログイン必須。
import express from "express";
import {
  getAccess,
  getErrors,
  releaseStopped,
  updateAccess,
} from "../controllers/adminAccessController.js";
import { admin, protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(protect, admin);
router.get("/", getAccess);
router.put("/", updateAccess);
router.get("/errors", getErrors);
router.post("/release", releaseStopped);

export default router;
