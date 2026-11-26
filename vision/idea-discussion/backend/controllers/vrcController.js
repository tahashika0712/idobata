import mongoose from "mongoose";
import ChatThread from "../models/ChatThread.js";
import QuestionLink from "../models/QuestionLink.js";
import QuestionVisualReport from "../models/QuestionVisualReport.js";
import ReportExample from "../models/ReportExample.js";
import SharpQuestion from "../models/SharpQuestion.js";
import Theme from "../models/Theme.js";
import VrcParticipantState from "../models/VrcParticipantState.js";
import {
  buildSynthesisView,
  getSynthesisEvent,
} from "../services/vrc/synthesisService.js";
import { VRC_CACHE_TTL_MS, VRC_LIMITS } from "../services/vrc/vrcConfig.js";
import {
  buildMockWorldState,
  buildWorldState,
  dedupeByDisplayName,
  emptyWorldState,
} from "../services/vrc/worldStateBuilder.js";
import {
  MOCK_VISUAL_REPORT_HTML,
  getRotatingImage,
} from "../services/vrc/visualReportImage.js";

// key -> { expiresAt, promise }
// promise をキャッシュすることで、TTL 切れ直後に30クライアントが同時に来てもDB集計は1回で済む
const cache = new Map();

export function clearWorldStateCache() {
  cache.clear();
}

async function resolveTheme(themeIdParam) {
  const candidate = themeIdParam || process.env.VRC_TARGET_THEME_ID;
  if (candidate) {
    if (!mongoose.Types.ObjectId.isValid(candidate)) return null;
    return Theme.findById(candidate).select("title").lean();
  }
  return Theme.findOne({ isActive: true })
    .sort({ createdAt: -1 })
    .select("title")
    .lean();
}

async function computeWorldState(themeIdParam) {
  const theme = await resolveTheme(themeIdParam);
  if (!theme) return emptyWorldState();
  const themeId = theme._id;

  const [questions, states, messageAgg] = await Promise.all([
    SharpQuestion.find({ themeId })
      .select("questionText tagLine")
      .sort({ createdAt: -1 })
      .limit(50)
      .lean(),
    VrcParticipantState.find({ themeId })
      .sort({ updatedAt: -1 })
      .limit(VRC_LIMITS.maxParticipants * 4)
      .select("vrcDisplayName stanceLabel shortSummary posX posY posZ")
      .lean(),
    ChatThread.aggregate([
      { $match: { themeId } },
      { $group: { _id: null, total: { $sum: { $size: "$messages" } } } },
    ]),
  ]);

  const supportCounts = new Map();
  const reportsByQuestionId = new Map();
  if (questions.length > 0) {
    const questionIds = questions.map((q) => q._id);
    const [linkAgg, latestReports] = await Promise.all([
      QuestionLink.aggregate([
        { $match: { questionId: { $in: questionIds } } },
        { $group: { _id: "$questionId", count: { $sum: 1 } } },
      ]),
      // 問いごとに最新バージョンの意見まとめレポートだけを取る
      ReportExample.aggregate([
        { $match: { questionId: { $in: questionIds } } },
        { $sort: { version: -1, createdAt: -1 } },
        {
          $group: {
            _id: "$questionId",
            introduction: { $first: "$introduction" },
            issues: { $first: "$issues" },
          },
        },
      ]),
    ]);
    for (const row of linkAgg) supportCounts.set(String(row._id), row.count);
    for (const row of latestReports) {
      reportsByQuestionId.set(String(row._id), row);
    }
  }

  return buildWorldState({
    theme,
    questions,
    supportCounts,
    participantStates: states,
    reportsByQuestionId,
    synthesis: buildSynthesisView(getSynthesisEvent(themeId)),
    participantCount: dedupeByDisplayName(states).length,
    totalMessages: messageAgg[0]?.total ?? 0,
  });
}

async function getCachedWorldState(themeIdParam) {
  const key = themeIdParam || "__default__";
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.expiresAt > now) return hit.promise;

  const promise = computeWorldState(themeIdParam);
  cache.set(key, { expiresAt: now + VRC_CACHE_TTL_MS, promise });
  promise.catch(() => cache.delete(key));
  return promise;
}

function sendJson(res, body) {
  // VRChat の StringDownloader は CORS を見ないが、ブラウザでの確認用に開放しておく（読み取り専用・個人情報なし）
  res.set("Access-Control-Allow-Origin", "*");
  res.set("Cache-Control", "public, max-age=3");
  res.json(body);
}

export const getWorldState = async (req, res) => {
  const { themeId, mock, count } = req.query;

  if (mock === "1" || mock === "true") {
    const n = count !== undefined ? Number.parseInt(count, 10) : undefined;
    return sendJson(
      res,
      buildMockWorldState({ count: Number.isFinite(n) ? n : undefined })
    );
  }

  if (themeId !== undefined && typeof themeId !== "string") {
    return res.status(400).json({ error: "Invalid themeId" });
  }
  if (themeId && !mongoose.Types.ObjectId.isValid(themeId)) {
    return res.status(400).json({ error: "Invalid themeId format" });
  }

  try {
    const state = await getCachedWorldState(themeId);
    return sendJson(res, state);
  } catch (error) {
    console.error("[VRC] Failed to build world state:", error);
    return res.status(500).json({ error: "Failed to build world state" });
  }
};

// ---- GET /api/vrc/visual-report.png ----
// いどばたのビジュアルレポート（HTML）を PNG にして返す。複数あれば 30 秒ごとに切り替わる。

const MAX_VISUAL_REPORTS = 5;

async function loadVisualReportEntries(themeIdParam) {
  const theme = await resolveTheme(themeIdParam);
  if (!theme) return [];
  const questions = await SharpQuestion.find({ themeId: theme._id })
    .select("questionText tagLine")
    .lean();
  if (questions.length === 0) return [];
  const questionIds = questions.map((q) => q._id);

  const [latest, linkAgg] = await Promise.all([
    QuestionVisualReport.aggregate([
      { $match: { questionId: { $in: questionIds } } },
      { $sort: { version: -1, createdAt: -1 } },
      {
        $group: {
          _id: "$questionId",
          reportId: { $first: "$_id" },
          version: { $first: "$version" },
          html: { $first: "$overallAnalysis" },
        },
      },
    ]),
    QuestionLink.aggregate([
      { $match: { questionId: { $in: questionIds } } },
      { $group: { _id: "$questionId", count: { $sum: 1 } } },
    ]),
  ]);
  const support = new Map(linkAgg.map((r) => [String(r._id), r.count]));
  const byId = new Map(questions.map((q) => [String(q._id), q]));

  return latest
    .filter((r) => typeof r.html === "string" && r.html.length > 0)
    .sort(
      (a, b) =>
        (support.get(String(b._id)) ?? 0) - (support.get(String(a._id)) ?? 0)
    )
    .slice(0, MAX_VISUAL_REPORTS)
    .map((r) => {
      const q = byId.get(String(r._id));
      return {
        key: `${r.reportId}:v${r.version}`,
        html: r.html,
        title: q?.tagLine || q?.questionText || "",
      };
    });
}

export const getVisualReportImage = async (req, res) => {
  const { themeId, mock } = req.query;
  if (themeId !== undefined && typeof themeId !== "string") {
    return res.status(400).json({ error: "Invalid themeId" });
  }
  if (themeId && !mongoose.Types.ObjectId.isValid(themeId)) {
    return res.status(400).json({ error: "Invalid themeId format" });
  }
  const rendererUrl = process.env.VRC_RENDERER_URL || "http://vrc-renderer:3100";

  try {
    const entries =
      mock === "1" || mock === "true"
        ? [{ key: "mock", html: MOCK_VISUAL_REPORT_HTML, title: "サンプル" }]
        : await loadVisualReportEntries(themeId);
    const png = await getRotatingImage({
      entries,
      rendererUrl,
      emptyMessage:
        "ビジュアルレポートはまだありません。\n管理画面で問いのビジュアルレポートを生成すると、ここに表示されます。",
    });
    res.set("Access-Control-Allow-Origin", "*");
    // VRChat 側が定期的に取り直すので、中継キャッシュさせない
    res.set("Cache-Control", "no-store");
    res.type("png").send(png);
  } catch (error) {
    console.error("[VRC] Failed to render visual report image:", error);
    res.status(503).json({ error: "Visual report renderer unavailable" });
  }
};
