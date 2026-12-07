import mongoose from "mongoose";
import SharpQuestion from "../models/SharpQuestion.js";
import Theme from "../models/Theme.js";
import {
  REPORT_KINDS,
  contentDisposition,
} from "../services/vrc/reportExport.js";
import { buildQuestionReportHtmls } from "../services/vrc/sessionService.js";
import { renderReportPage } from "../services/vrc/visualReportImage.js";
import { createZip, safeFileName } from "../services/vrc/zipWriter.js";

// GET /api/themes/:themeId/questions/:questionId/export/:file
//   file = opinion.html | opinion.png | debate.html | debate.png | illustration.html | illustration.png | all.zip
// 参加者が自分の端末にレポートを保存・共有するための公開エンドポイント（画面に出ている内容と同じもの）。

const FILE_PATTERN = /^(opinion|debate|illustration)\.(html|png)$/;

export const exportQuestionReport = async (req, res) => {
  const { themeId, questionId, file } = req.params;
  if (
    !mongoose.Types.ObjectId.isValid(themeId) ||
    !mongoose.Types.ObjectId.isValid(questionId)
  ) {
    return res.status(400).json({ message: "Invalid ID format" });
  }
  const match = FILE_PATTERN.exec(file);
  if (!match && file !== "all.zip") {
    return res.status(400).json({ message: "Unknown export file" });
  }

  try {
    const [question, theme] = await Promise.all([
      SharpQuestion.findOne({ _id: questionId, themeId }).lean(),
      Theme.findById(themeId).select("title").lean(),
    ]);
    if (!question || !theme)
      return res.status(404).json({ message: "Question not found" });

    const reports = await buildQuestionReportHtmls(question, theme.title);
    const base = safeFileName(question.tagLine || question.questionText, 30);
    res.set("Cache-Control", "no-store");

    if (file === "all.zip") {
      const kinds = Object.keys(reports);
      if (kinds.length === 0)
        return res.status(404).json({ message: "No reports yet" });
      const files = [];
      for (const kind of kinds) {
        const label = REPORT_KINDS[kind];
        files.push({ name: `${base}_${label}.html`, data: reports[kind].html });
        try {
          files.push({
            name: `${base}_${label}.png`,
            data: await renderReportPage(reports[kind].html),
          });
        } catch (error) {
          console.warn(
            `[Report Export] PNG skipped for ${questionId}/${kind}: ${error.message}`
          );
        }
      }
      res.set(
        "Content-Disposition",
        contentDisposition(`${base}_レポート.zip`)
      );
      return res.type("application/zip").send(createZip(files));
    }

    const [, kind, ext] = match;
    const report = reports[kind];
    if (!report)
      return res
        .status(404)
        .json({ message: "This report has not been generated yet" });
    const fileName = `${base}_${REPORT_KINDS[kind]}.${ext}`;

    if (ext === "html") {
      res.set("Content-Disposition", contentDisposition(fileName));
      return res.type("html").send(report.html);
    }
    try {
      const png = await renderReportPage(report.html);
      res.set("Content-Disposition", contentDisposition(fileName));
      return res.type("png").send(png);
    } catch (error) {
      console.error(
        `[Report Export] PNG render failed for ${questionId}/${kind}:`,
        error
      );
      return res.status(503).json({ message: "Image renderer unavailable" });
    }
  } catch (error) {
    console.error(`[Report Export] Failed for ${questionId}/${file}:`, error);
    return res.status(500).json({ message: "Failed to export report" });
  }
};
