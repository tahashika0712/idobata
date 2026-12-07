import express from "express";
import {
  getQuestionDetails,
  getQuestionsByTheme,
  getVisualReport,
  triggerDebateAnalysisGeneration,
  triggerDigestGeneration,
  triggerPolicyGeneration,
  triggerReportGeneration,
  triggerVisualReportGeneration,
} from "../controllers/questionController.js";
import { exportQuestionReport } from "../controllers/reportExportController.js";

const router = express.Router({ mergeParams: true });

router.get("/", getQuestionsByTheme);

router.get("/:questionId/details", getQuestionDetails);

// 参加者がレポートを手元に保存する（HTML / PNG / まとめて ZIP）
router.get("/:questionId/export/:file", exportQuestionReport);

router.post("/:questionId/generate-policy", triggerPolicyGeneration);

router.post("/:questionId/generate-digest", triggerDigestGeneration);

router.post(
  "/:questionId/generate-visual-report",
  triggerVisualReportGeneration
);
router.post("/:questionId/generate-report", triggerReportGeneration);
router.post(
  "/:questionId/generate-debate-analysis",
  triggerDebateAnalysisGeneration
);

router.get("/:questionId/visual-report", getVisualReport);

export default router;
