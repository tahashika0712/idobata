// [tahashika] 管理画面の「重要論点」：状態の一覧と、表示・非表示の切り替え（上流には無い追加）
import mongoose from "mongoose";
import DebateAnalysis from "../models/DebateAnalysis.js";
import Problem from "../models/Problem.js";
import QuestionLink from "../models/QuestionLink.js";
import QuestionVisualReport from "../models/QuestionVisualReport.js";
import ReportExample from "../models/ReportExample.js";
import SharpQuestion from "../models/SharpQuestion.js";
import Solution from "../models/Solution.js";
import {
  isGenerating,
  linkingProgress,
  reportStatus,
} from "../services/generationStatus.js";
import { linkQuestionToAllItems } from "../workers/linkingWorker.js";

const REPORT_MODELS = {
  visual: QuestionVisualReport,
  debate: DebateAnalysis,
  report: ReportExample,
};

const validId = (id) => mongoose.Types.ObjectId.isValid(id);

async function questionStatus(question) {
  const questionId = question._id;
  const links = await QuestionLink.find({ questionId })
    .select("linkedItemId createdAt")
    .lean();
  const reports = {};
  await Promise.all(
    Object.entries(REPORT_MODELS).map(async ([type, Model]) => {
      const latest = await Model.findOne({ questionId })
        .sort({ version: -1 })
        .select("createdAt sourceProblemIds sourceSolutionIds")
        .lean();
      reports[type] = reportStatus(type, questionId, latest, links);
    })
  );
  return {
    _id: questionId,
    questionText: question.questionText,
    tagLine: question.tagLine,
    tags: question.tags,
    createdAt: question.createdAt,
    hiddenAt: question.hiddenAt ?? null,
    opinions: links.length,
    linking: linkingProgress(questionId),
    reports,
  };
}

// GET /api/admin/questions/:themeId
export const listQuestions = async (req, res) => {
  const { themeId } = req.params;
  if (!validId(themeId)) {
    return res.status(400).json({ message: "テーマの ID が正しくありません" });
  }
  try {
    const questions = await SharpQuestion.find({ themeId })
      .sort({ createdAt: -1 })
      .lean();
    res.json({
      generating: isGenerating(themeId),
      questions: await Promise.all(questions.map(questionStatus)),
    });
  } catch (error) {
    console.error("[AdminQuestion] Failed to list questions:", error);
    res.status(500).json({ message: "重要論点を読み込めませんでした" });
  }
};

// PATCH /api/admin/questions/:themeId/:questionId  { hidden: boolean }
export const setQuestionHidden = async (req, res) => {
  const { themeId, questionId } = req.params;
  const { hidden } = req.body ?? {};
  if (
    !validId(themeId) ||
    !validId(questionId) ||
    typeof hidden !== "boolean"
  ) {
    return res.status(400).json({ message: "指定が正しくありません" });
  }
  try {
    const question = await SharpQuestion.findOne({ _id: questionId, themeId });
    if (!question) {
      return res.status(404).json({ message: "論点が見つかりません" });
    }
    const hiddenAt = question.hiddenAt;
    if (hidden !== Boolean(hiddenAt)) {
      question.hiddenAt = hidden ? new Date() : null;
      await question.save();
      // 非表示の間に増えた・変わった意見は紐付いていないので、戻すときに補う
      if (!hidden) {
        const changed = { themeId, updatedAt: { $gt: hiddenAt } };
        if (
          (await Problem.exists(changed)) ||
          (await Solution.exists(changed))
        ) {
          linkQuestionToAllItems(questionId);
        }
      }
    }
    res.json({ hiddenAt: question.hiddenAt });
  } catch (error) {
    console.error("[AdminQuestion] Failed to change visibility:", error);
    res.status(500).json({ message: "切り替えられませんでした" });
  }
};
