import express from "express";
import {
  getVisualReportImage,
  getWorldState,
} from "../controllers/vrcController.js";
import {
  downloadSessionArchive,
  getSessionStatus,
  resetSessionHandler,
} from "../controllers/vrcSessionController.js";
import { admin, protect } from "../middleware/authMiddleware.js";

const router = express.Router();

// VRChat ワールドからポーリングされる公開・読み取り専用エンドポイント
router.get("/world-state", getWorldState);
// いどばたのビジュアルレポートを VRChat 用の PNG にして返す（VRCImageDownloader 用）
router.get("/visual-report.png", getVisualReportImage);

// 主催者専用: 開催の状態確認・ログの ZIP ダウンロード・開催の終了（リセット）
router.get("/admin/themes/:themeId/session", protect, admin, getSessionStatus);
router.get("/admin/themes/:themeId/archive.zip", protect, admin, downloadSessionArchive);
router.post("/admin/themes/:themeId/reset", protect, admin, resetSessionHandler);

export default router;
