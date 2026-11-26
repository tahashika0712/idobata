import express from "express";
import {
  getVisualReportImage,
  getWorldState,
} from "../controllers/vrcController.js";

const router = express.Router();

// VRChat ワールドからポーリングされる公開・読み取り専用エンドポイント
router.get("/world-state", getWorldState);
// いどばたのビジュアルレポートを VRChat 用の PNG にして返す（VRCImageDownloader 用）
router.get("/visual-report.png", getVisualReportImage);

export default router;
