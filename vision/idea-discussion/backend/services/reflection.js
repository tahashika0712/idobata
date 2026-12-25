// [tahashika] 参加者が、自分の意見をレポートに反映させる（上流には無い追加）
// まだどのレポートにも入っていない自分の意見が一定数たまると、その意見が一番多く関係する論点 1 つの
// レポート・論点まとめ・イラスト要約を作り直せる。回数はサイト全体で 1 日ごとに数える。
import ChatThread from "../models/ChatThread.js";
import DebateAnalysis from "../models/DebateAnalysis.js";
import QuestionLink from "../models/QuestionLink.js";
import QuestionVisualReport from "../models/QuestionVisualReport.js";
import ReflectionDay from "../models/ReflectionDay.js";
import ReflectionRun from "../models/ReflectionRun.js";
import ReportExample from "../models/ReportExample.js";
import SharpQuestion from "../models/SharpQuestion.js";
import Theme from "../models/Theme.js";
import { visibleOnly } from "../models/questionVisibility.js";
import { generateDebateAnalysisTask } from "../workers/debateAnalysisGenerator.js";
import { generateReportExample } from "../workers/reportGenerator.js";
import { generateVisualReport } from "../workers/visualReportGenerator.js";
import { effectiveMode, getAccessSettings } from "./accessSettings.js";
import { withReflectionRun } from "./aiUsage.js";
import {
  isReportRunning,
  linkingProgress,
  newLinks,
  startReport,
} from "./generationStatus.js";

const REPORTS = {
  report: { Model: ReportExample, run: generateReportExample },
  debate: { Model: DebateAnalysis, run: generateDebateAnalysisTask },
  visual: { Model: QuestionVisualReport, run: generateVisualReport },
};

// 作成の進み具合。メモリ上だけに持つ（再起動すると作成そのものも止まる）
const jobs = new Map(); // "themeId:userId" → { questionId, title, state: running|done|failed }

export function resetReflectionJobs() {
  jobs.clear();
}

/** 日本時間の日付（YYYY-MM-DD） */
export const dayKey = (now = Date.now()) =>
  new Date(now + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);

export async function usedToday() {
  const doc = await ReflectionDay.findOne({ day: dayKey() }).lean();
  return doc?.count ?? 0;
}

/** 今日の 1 回分を取る。同時に押されても上限を超えない。取れなければ null、取れたら返すための関数 */
async function takeSlot(max) {
  const day = dayKey();
  try {
    await ReflectionDay.findOneAndUpdate(
      { day, count: { $lt: max } },
      { $inc: { count: 1 } },
      { upsert: true }
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
    // 今日の分がすでにある。同時に作られただけなら空きが残っているので、もう一度だけ試す
    const updated = await ReflectionDay.findOneAndUpdate(
      { day, count: { $lt: max } },
      { $inc: { count: 1 } }
    );
    if (!updated) return null;
  }
  return () => ReflectionDay.updateOne({ day }, { $inc: { count: -1 } });
}

/** この人の未反映の意見の数と、論点ごとの作り直しの候補（意見の多い順） */
async function findPending(themeId, userId, questions) {
  const threads = await ChatThread.find({ themeId, userId })
    .select("extractedProblemIds extractedSolutionIds")
    .lean();
  const mine = threads.flatMap((t) => [
    ...(t.extractedProblemIds ?? []),
    ...(t.extractedSolutionIds ?? []),
  ]);
  if (mine.length === 0) return { count: 0, candidates: [] };

  const links = await QuestionLink.find({
    questionId: { $in: questions.map((q) => q._id) },
    linkedItemId: { $in: mine },
  }).lean();

  const reflected = new Set(); // どれか 1 つの論点で、3 種類すべてに入っている意見
  const perQuestion = await Promise.all(
    questions.map(async (question) => {
      const own = links.filter((l) => l.questionId.equals(question._id));
      if (own.length === 0) return null;
      const stale = new Set();
      const types = [];
      for (const [type, { Model }] of Object.entries(REPORTS)) {
        const latest = await Model.findOne({ questionId: question._id })
          .sort({ version: -1 })
          .select("createdAt sourceProblemIds sourceSolutionIds")
          .lean();
        const missing = latest ? newLinks(latest, own) : own;
        if (missing.length > 0) types.push(type);
        for (const l of missing) stale.add(String(l.linkedItemId));
      }
      for (const l of own) {
        const id = String(l.linkedItemId);
        if (!stale.has(id)) reflected.add(id);
      }
      return { question, own, types };
    })
  );

  const pending = new Set(
    links.map((l) => String(l.linkedItemId)).filter((id) => !reflected.has(id))
  );
  const candidates = perQuestion
    .filter(Boolean)
    .map((c) => {
      const own = c.own.filter((l) => pending.has(String(l.linkedItemId)));
      return {
        question: c.question,
        types: c.types,
        count: own.length,
        score: own.reduce((sum, l) => sum + (l.relevanceScore || 0), 0),
      };
    })
    .filter((c) => c.count > 0)
    .sort((a, b) => b.count - a.count || b.score - a.score);
  return { count: pending.size, candidates };
}

const isBusy = (questionId) =>
  linkingProgress(questionId) !== null ||
  Object.keys(REPORTS).some((type) => isReportRunning(type, questionId)) ||
  [...jobs.values()].some(
    (j) => j.state === "running" && j.questionId === String(questionId)
  );

async function evaluate(themeId, userId) {
  const settings = await getAccessSettings();
  const { minOpinions, questionsPerDay } = settings.reflection;
  if (effectiveMode(settings) === "event" || questionsPerDay === 0) {
    return { status: { state: "hidden" } };
  }
  const theme = await Theme.findById(themeId)
    .select("isActive disableNewComment")
    .lean();
  if (!theme || !theme.isActive || theme.disableNewComment) {
    return { status: { state: "hidden" } };
  }
  const questions = await SharpQuestion.find({ themeId, ...visibleOnly })
    .select("questionText tagLine")
    .lean();
  if (questions.length === 0) return { status: { state: "hidden" } };

  const job = jobs.get(`${themeId}:${userId}`) ?? null;
  if (job?.state === "running") return { status: { state: "running", job } };

  const { count, candidates } = await findPending(themeId, userId, questions);
  const status = { state: "ready", count, needed: minOpinions, job };
  if (count < minOpinions)
    return { status: { ...status, state: "collecting" } };
  if ((await usedToday()) >= questionsPerDay) {
    return { status: { ...status, state: "full" } };
  }
  const target = candidates.find((c) => !isBusy(c.question._id));
  if (!target) return { status: { ...status, state: "busy" } };
  return { status, target, questionsPerDay };
}

/** 画面に出す状態: hidden / collecting / ready / running / full / busy */
export async function getReflectionStatus(themeId, userId) {
  return (await evaluate(themeId, userId)).status;
}

/** 作り直しを始める。始められないときは、その理由が分かる状態を返す */
export async function startReflection(themeId, userId) {
  const { status, target, questionsPerDay } = await evaluate(themeId, userId);
  if (!target) return status;

  const key = `${themeId}:${userId}`;
  const questionId = String(target.question._id);
  // evaluate を待つ間に、別の人（または同じ人の二度押し）が始めていないか
  if (jobs.get(key)?.state === "running") {
    return { state: "running", job: jobs.get(key) };
  }
  if (isBusy(questionId)) return { ...status, state: "busy" };

  const previous = jobs.get(key);
  const job = {
    questionId,
    title: target.question.tagLine || target.question.questionText,
    state: "running",
  };
  jobs.set(key, job);
  const cancel = () => {
    if (previous) jobs.set(key, previous);
    else jobs.delete(key);
  };

  let giveBack;
  try {
    giveBack = await takeSlot(questionsPerDay);
  } catch (error) {
    cancel();
    throw error;
  }
  if (!giveBack) {
    cancel();
    return { ...status, state: "full" };
  }

  const startedAt = new Date();
  const run = new ReflectionRun({
    startedAt,
    title: job.title,
    types: target.types,
  });
  await saveRun(run);
  const started = target.types.map(
    (type) =>
      new Promise((resolve) => {
        const refused = startReport(type, questionId, async () => {
          try {
            await withReflectionRun(run._id, () =>
              REPORTS[type].run(questionId)
            );
          } finally {
            resolve(type);
          }
        });
        if (refused) resolve(null);
      })
  );
  console.log(
    `[Reflection] rebuilding ${target.types.join(", ")} for question ${questionId}`
  );
  finish(job, run, questionId, started, giveBack, cancel);
  return { state: "running", job };
}

/** 全部終わるのを待ち、新しい版ができたかを確かめる（生成側はエラーを投げずに終わることがある） */
async function finish(job, run, questionId, started, giveBack, cancel) {
  let state = "failed";
  try {
    const types = (await Promise.all(started)).filter(Boolean);
    if (types.length === 0) {
      cancel();
      await giveBack();
      await run.deleteOne();
      return;
    }
    const made = await Promise.all(
      types.map((type) =>
        REPORTS[type].Model.exists({
          questionId,
          createdAt: { $gte: run.startedAt },
        })
      )
    );
    run.types = types;
    if (made.every(Boolean)) state = "done";
  } catch (error) {
    console.error("[Reflection] failed:", error);
  }
  run.state = state;
  await saveRun(run);
  job.state = state;
}

/** 管理画面に出す記録。残せなくても、作り直しは続ける */
async function saveRun(run) {
  try {
    await run.save();
  } catch (error) {
    console.error("[Reflection] failed to save the record:", error.message);
  }
}
