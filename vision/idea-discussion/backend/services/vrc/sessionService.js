// 開催（セッション）の管理: ログの ZIP 書き出し、開催ごとのリセット、ワールドが空になったときの自動リセット。
//
// リセットで消すもの（テーマに紐づく参加者由来のデータ）:
//   対話（ChatThread）、参加者の立ち位置（VrcParticipantState）、抽出した課題・解決案、問いとの紐付け、
//   各レポート（意見まとめ・論点まとめ・イラスト要約・ダイジェスト・政策ドラフト）、いいね、
//   他のテーマで使われていない参加者ユーザー（User）。
// 残すもの: テーマと問い（SharpQuestion）。次の開催でそのまま使える。主催者が取り込んだ元データ（ImportedItem）も残す。
import fs from "node:fs/promises";
import path from "node:path";
import mongoose from "mongoose";
import ChatThread from "../../models/ChatThread.js";
import DebateAnalysis from "../../models/DebateAnalysis.js";
import DigestDraft from "../../models/DigestDraft.js";
import Like from "../../models/Like.js";
import PolicyDraft from "../../models/PolicyDraft.js";
import Problem from "../../models/Problem.js";
import QuestionLink from "../../models/QuestionLink.js";
import QuestionVisualReport from "../../models/QuestionVisualReport.js";
import ReportExample from "../../models/ReportExample.js";
import SharpQuestion from "../../models/SharpQuestion.js";
import Solution from "../../models/Solution.js";
import Theme from "../../models/Theme.js";
import User from "../../models/User.js";
import VrcParticipantState from "../../models/VrcParticipantState.js";
import {
  buildDebateHtml,
  buildIllustrationHtml,
  buildOpinionHtml,
} from "./reportExport.js";
import { clearSynthesisEvent } from "./synthesisService.js";
import { resolveTheme } from "./themeResolver.js";
import {
  clearVisualReportCache,
  renderReportPage,
} from "./visualReportImage.js";
import { createZip, safeFileName } from "./zipWriter.js";

// ---------------------------------------------------------------------------
// 問いごとの最新レポート
// ---------------------------------------------------------------------------

async function latestByQuestion(Model, questionIds) {
  if (questionIds.length === 0) return new Map();
  const docs = await Model.find({ questionId: { $in: questionIds } })
    .sort({ version: -1, createdAt: -1 })
    .lean();
  const map = new Map();
  for (const d of docs) {
    const key = String(d.questionId);
    if (!map.has(key)) map.set(key, d);
  }
  return map;
}

/** 1つの問いについて、保存できるレポートの HTML を作る（無いものは含めない） */
export async function buildQuestionReportHtmls(question, themeTitle) {
  const ids = [question._id];
  const [opinion, debate, visual] = await Promise.all([
    latestByQuestion(ReportExample, ids),
    latestByQuestion(DebateAnalysis, ids),
    latestByQuestion(QuestionVisualReport, ids),
  ]);
  const key = String(question._id);
  const questionText = question.tagLine || question.questionText;
  const out = {};
  const o = opinion.get(key);
  if (o)
    out.opinion = {
      data: o,
      html: buildOpinionHtml({ themeTitle, questionText, report: o }),
    };
  const d = debate.get(key);
  if (d)
    out.debate = {
      data: d,
      html: buildDebateHtml({ themeTitle, questionText, debate: d }),
    };
  const v = visual.get(key);
  if (v?.overallAnalysis)
    out.illustration = {
      data: v,
      html: buildIllustrationHtml({ html: v.overallAnalysis }),
    };
  return out;
}

// ---------------------------------------------------------------------------
// 件数・ZIP
// ---------------------------------------------------------------------------

async function themeScope(themeId) {
  const questions = await SharpQuestion.find({ themeId }).lean();
  const questionIds = questions.map((q) => q._id);
  return { questions, questionIds };
}

export async function getSessionCounts(themeIdInput) {
  const themeId = new mongoose.Types.ObjectId(String(themeIdInput));
  const { questionIds } = await themeScope(themeId);
  const [
    participants,
    threads,
    messageAgg,
    problems,
    solutions,
    links,
    opinion,
    debate,
    visual,
  ] = await Promise.all([
    VrcParticipantState.countDocuments({ themeId }),
    ChatThread.countDocuments({ themeId }),
    ChatThread.aggregate([
      { $match: { themeId } },
      { $group: { _id: null, total: { $sum: { $size: "$messages" } } } },
    ]),
    Problem.countDocuments({ themeId }),
    Solution.countDocuments({ themeId }),
    QuestionLink.countDocuments({ questionId: { $in: questionIds } }),
    ReportExample.countDocuments({ questionId: { $in: questionIds } }),
    DebateAnalysis.countDocuments({ questionId: { $in: questionIds } }),
    QuestionVisualReport.countDocuments({ questionId: { $in: questionIds } }),
  ]);
  return {
    questions: questionIds.length,
    participants,
    threads,
    messages: messageAgg[0]?.total ?? 0,
    problems,
    solutions,
    links,
    reports: opinion + debate + visual,
  };
}

function json(value) {
  return JSON.stringify(value, null, 2);
}

function transcript(threads, nameByUserId) {
  return threads
    .map((t) => {
      const name = nameByUserId.get(t.userId) || "(表示名なし)";
      const lines = (t.messages ?? []).map((m) => {
        const who =
          m.role === "user"
            ? name
            : m.role === "assistant"
              ? "壁打ちAI"
              : m.role;
        const at = m.timestamp ? new Date(m.timestamp).toISOString() : "";
        return `[${at}] ${who}:\n${m.content}\n`;
      });
      return `==== ${name} (userId: ${t.userId}, thread: ${t._id}) ====\n${lines.join("\n")}`;
    })
    .join("\n\n");
}

const README = `VR熟議ラボ 開催ログ

このZIPには、1回の開催で集まったデータがすべて入っています。参加者の表示名と対話の全文を含むため、取り扱いに注意してください。

manifest.json            書き出し日時・テーマ・件数
theme.json / questions.json   テーマと問い
participants.json        参加者の表示名と立ち位置（2軸スコア・立場ラベル・要約）
chats/transcript.txt     対話の全文（読みやすい形）
chats/threads.json       対話の全文（元データ）
extracted/               対話から抽出した課題・解決案と、問いとの紐付け
reports/<番号>_<問い>/   問いごとのレポート（.json は元データ、.html はブラウザで開ける形、.png は画像）
likes.json / users.json  いいねと参加者ユーザー
`;

/**
 * 開催ログ一式の ZIP を作る。
 * renderPng: レポートの PNG も入れるか（画像変換サービスが止まっていれば自動で省く）
 */
export async function buildSessionArchive(
  themeId,
  { renderPng = true, pngBudgetMs = 60_000, now = new Date() } = {}
) {
  const theme = await Theme.findById(themeId).lean();
  if (!theme) throw new Error("Theme not found");
  const { questions, questionIds } = await themeScope(themeId);

  const [participants, threads, problems, solutions, links] = await Promise.all(
    [
      VrcParticipantState.find({ themeId }).sort({ updatedAt: -1 }).lean(),
      ChatThread.find({ themeId }).sort({ createdAt: 1 }).lean(),
      Problem.find({ themeId }).lean(),
      Solution.find({ themeId }).lean(),
      QuestionLink.find({ questionId: { $in: questionIds } }).lean(),
    ]
  );
  const userIds = [...new Set(threads.map((t) => t.userId))];
  const itemIds = [
    ...questionIds,
    ...problems.map((p) => p._id),
    ...solutions.map((s) => s._id),
  ];
  const [likes, users, digests, policies] = await Promise.all([
    Like.find({ targetId: { $in: itemIds } }).lean(),
    User.find({ userId: { $in: userIds } }).lean(),
    DigestDraft.find({ questionId: { $in: questionIds } }).lean(),
    PolicyDraft.find({ questionId: { $in: questionIds } }).lean(),
  ]);
  const nameByUserId = new Map(
    participants.map((p) => [p.userId, p.vrcDisplayName])
  );

  const files = [
    { name: "README.txt", data: README },
    { name: "theme.json", data: json(theme) },
    { name: "questions.json", data: json(questions) },
    { name: "participants.json", data: json(participants) },
    { name: "chats/transcript.txt", data: transcript(threads, nameByUserId) },
    { name: "chats/threads.json", data: json(threads) },
    { name: "extracted/problems.json", data: json(problems) },
    { name: "extracted/solutions.json", data: json(solutions) },
    { name: "extracted/question_links.json", data: json(links) },
    { name: "likes.json", data: json(likes) },
    { name: "users.json", data: json(users) },
  ];

  const pngDeadline = Date.now() + pngBudgetMs;
  let pngEnabled = renderPng;
  const pngSkipped = [];
  const reportIndex = [];
  for (const [i, q] of questions.entries()) {
    const reports = await buildQuestionReportHtmls(q, theme.title);
    const dir = `reports/${String(i + 1).padStart(2, "0")}_${safeFileName(q.tagLine || q.questionText, 24)}`;
    const qDigests = digests.filter(
      (d) => String(d.questionId) === String(q._id)
    );
    const qPolicies = policies.filter(
      (d) => String(d.questionId) === String(q._id)
    );
    if (qDigests.length)
      files.push({ name: `${dir}/digest_drafts.json`, data: json(qDigests) });
    if (qPolicies.length)
      files.push({ name: `${dir}/policy_drafts.json`, data: json(qPolicies) });
    for (const [kind, r] of Object.entries(reports)) {
      files.push({ name: `${dir}/${kind}.json`, data: json(r.data) });
      files.push({ name: `${dir}/${kind}.html`, data: r.html });
      if (pngEnabled && Date.now() < pngDeadline) {
        try {
          files.push({
            name: `${dir}/${kind}.png`,
            data: await renderReportPage(r.html),
          });
        } catch (error) {
          console.warn(
            `[VRC Session] PNG render skipped (${error.message}); archive continues without PNG.`
          );
          pngEnabled = false; // 画像変換サービスが止まっていれば以降も試さない
          pngSkipped.push(`${dir}/${kind}.png`);
        }
      } else if (renderPng) {
        pngSkipped.push(`${dir}/${kind}.png`);
      }
    }
    reportIndex.push({
      dir,
      questionId: q._id,
      question: q.questionText,
      reports: Object.keys(reports),
    });
  }

  const counts = await getSessionCounts(themeId);
  files.splice(1, 0, {
    name: "manifest.json",
    data: json({
      exportedAt: now.toISOString(),
      theme: { id: theme._id, title: theme.title },
      counts,
      reports: reportIndex,
      pngSkipped,
    }),
  });

  // ファイル名の日時は主催者 PC の現地時刻
  const pad = (n) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return {
    fileName: `idobata-log_${safeFileName(theme.title, 30)}_${stamp}.zip`,
    buffer: createZip(files, { date: now }),
    counts,
  };
}

// ---------------------------------------------------------------------------
// リセット
// ---------------------------------------------------------------------------

const resetListeners = new Set();
/** リセット時に呼ぶ処理（world-state のキャッシュ破棄など）を登録する */
export function onSessionReset(fn) {
  resetListeners.add(fn);
}

const lastResets = new Map(); // themeId -> { at, reason, deleted, archivePath }

export async function resetSession(themeId, { reason = "manual" } = {}) {
  const { questionIds } = await themeScope(themeId);
  const [threads, problems, solutions] = await Promise.all([
    ChatThread.find({ themeId }).select("userId").lean(),
    Problem.find({ themeId }).select("_id").lean(),
    Solution.find({ themeId }).select("_id").lean(),
  ]);
  const itemIds = [
    ...questionIds,
    ...problems.map((p) => p._id),
    ...solutions.map((s) => s._id),
  ];
  const userIds = [...new Set(threads.map((t) => t.userId))];
  const qFilter = { questionId: { $in: questionIds } };

  const results = await Promise.all([
    ChatThread.deleteMany({ themeId }),
    VrcParticipantState.deleteMany({ themeId }),
    Problem.deleteMany({ themeId }),
    Solution.deleteMany({ themeId }),
    QuestionLink.deleteMany(qFilter),
    ReportExample.deleteMany(qFilter),
    DebateAnalysis.deleteMany(qFilter),
    QuestionVisualReport.deleteMany(qFilter),
    DigestDraft.deleteMany(qFilter),
    PolicyDraft.deleteMany(qFilter),
    Like.deleteMany({ targetId: { $in: itemIds } }),
  ]);
  const keys = [
    "threads",
    "participants",
    "problems",
    "solutions",
    "links",
    "opinionReports",
    "debateReports",
    "visualReports",
    "digestDrafts",
    "policyDrafts",
    "likes",
  ];
  const deleted = Object.fromEntries(
    keys.map((k, i) => [k, results[i].deletedCount ?? 0])
  );

  // 他のテーマで対話していない参加者ユーザーだけ消す
  if (userIds.length > 0) {
    const stillUsed = await ChatThread.distinct("userId", {
      userId: { $in: userIds },
    });
    const orphan = userIds.filter((u) => !stillUsed.includes(u));
    deleted.users = orphan.length
      ? (await User.deleteMany({ userId: { $in: orphan } })).deletedCount
      : 0;
  } else {
    deleted.users = 0;
  }

  clearSynthesisEvent(themeId);
  clearVisualReportCache();
  for (const fn of resetListeners) fn(themeId);

  const record = {
    at: new Date().toISOString(),
    reason,
    deleted,
    archivePath: null,
  };
  lastResets.set(String(themeId), record);
  console.log(`[VRC Session] Reset theme ${themeId} (${reason}):`, deleted);
  return record;
}

/** VRC_ARCHIVE_DIR が設定されていれば、ZIP をそのフォルダに書き出す（自動リセット前の保全用） */
export async function writeArchiveToDir(
  themeId,
  dir = process.env.VRC_ARCHIVE_DIR
) {
  if (!dir) return null;
  const { fileName, buffer } = await buildSessionArchive(themeId);
  await fs.mkdir(dir, { recursive: true });
  const filePath = path.resolve(dir, fileName);
  await fs.writeFile(filePath, buffer);
  return filePath;
}

// ---------------------------------------------------------------------------
// 自動リセット: ワールドからのポーリングが止まり、対話も止まったら開催を終える
// ---------------------------------------------------------------------------

const worldPolls = new Map(); // themeId param ("" = 既定テーマ) -> 最後にワールドが world-state を取った時刻

export function autoResetIdleMs() {
  const raw = process.env.VRC_AUTO_RESET_IDLE_MIN;
  const min = raw === undefined || raw === "" ? 15 : Number(raw);
  return Number.isFinite(min) && min > 0 ? min * 60_000 : 0;
}

/** world-state への実データのリクエスト（mock 以外）ごとに呼ぶ */
export function recordWorldPoll(themeIdParam, now = Date.now()) {
  worldPolls.set(themeIdParam || "", now);
}

async function lastActivityAt(themeId) {
  const [thread, state] = await Promise.all([
    ChatThread.findOne({ themeId })
      .sort({ updatedAt: -1 })
      .select("updatedAt")
      .lean(),
    VrcParticipantState.findOne({ themeId })
      .sort({ updatedAt: -1 })
      .select("updatedAt")
      .lean(),
  ]);
  return Math.max(
    thread?.updatedAt?.getTime?.() ?? 0,
    state?.updatedAt?.getTime?.() ?? 0
  );
}

/**
 * 自動リセットの判定と実行（1分ごとに呼ぶ）。条件:
 *  - 前回のリセット以降にワールドが world-state を取りに来ていた（＝開催していた）
 *  - 最後のポーリングから idle 時間が経った（＝ワールドに誰もいない）
 *  - 最後の対話・立ち位置更新からも idle 時間が経った（ブラウザだけで対話が続いていない）
 *  - 消すデータがある
 */
export async function runAutoResetCheck(now = Date.now()) {
  const idleMs = autoResetIdleMs();
  if (idleMs === 0) return [];
  const done = [];
  for (const [key, polledAt] of [...worldPolls]) {
    if (now - polledAt < idleMs) continue;
    const theme = await resolveTheme(key || undefined);
    if (!theme) {
      worldPolls.delete(key);
      continue;
    }
    const activity = await lastActivityAt(theme._id);
    if (now - activity < idleMs) continue;
    worldPolls.delete(key);
    if (activity === 0) continue; // データなし

    let archivePath = null;
    try {
      archivePath = await writeArchiveToDir(theme._id);
    } catch (error) {
      // ログを残す設定なのに書き出せなかったときは、データを消さずに次回へ持ち越す
      console.error(
        "[VRC Session] Auto archive failed; skip auto reset:",
        error
      );
      worldPolls.set(key, polledAt);
      continue;
    }
    const record = await resetSession(theme._id, { reason: "auto" });
    record.archivePath = archivePath;
    done.push({ themeId: String(theme._id), ...record });
  }
  return done;
}

let timer = null;
export function startAutoResetMonitor(intervalMs = 60_000) {
  if (timer || autoResetIdleMs() === 0) return;
  timer = setInterval(() => {
    runAutoResetCheck().catch((err) =>
      console.error("[VRC Session] Auto reset check failed:", err)
    );
  }, intervalMs);
  timer.unref?.();
  console.log(
    `[VRC Session] Auto reset enabled: ${autoResetIdleMs() / 60_000} min after the world goes empty.`
  );
}

export function getSessionMonitorState(themeId, themeIdParam = "") {
  const polledAt = worldPolls.get(themeIdParam);
  return {
    autoResetIdleMin: autoResetIdleMs() / 60_000,
    archiveDir: process.env.VRC_ARCHIVE_DIR || null,
    lastWorldPollAt: polledAt ? new Date(polledAt).toISOString() : null,
    lastReset: lastResets.get(String(themeId)) ?? null,
  };
}

/** テスト用 */
export function resetSessionMonitorState() {
  worldPolls.clear();
  lastResets.clear();
}
