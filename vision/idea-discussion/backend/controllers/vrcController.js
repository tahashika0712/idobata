import mongoose from "mongoose";
import ChatThread from "../models/ChatThread.js";
import QuestionLink from "../models/QuestionLink.js";
import ReportExample from "../models/ReportExample.js";
import SharpQuestion from "../models/SharpQuestion.js";
import Theme from "../models/Theme.js";
import VrcParticipantState from "../models/VrcParticipantState.js";
import { VRC_CACHE_TTL_MS, VRC_LIMITS } from "../services/vrc/vrcConfig.js";
import {
  buildMockWorldState,
  buildWorldState,
  dedupeByDisplayName,
  emptyWorldState,
} from "../services/vrc/worldStateBuilder.js";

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
