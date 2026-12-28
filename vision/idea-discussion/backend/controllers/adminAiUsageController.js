// [tahashika] 管理画面「AI の利用と費用」の API（上流には無い追加）
import AiUsage from "../models/AiUsage.js";
import ReflectionRun from "../models/ReflectionRun.js";
import {
  isGoogleDirectModel,
  isGooglePaused,
} from "../services/googleDirect.js";
import {
  DEFAULT_LLM_BASE_URL,
  getLLMClientOptions,
} from "../services/llmService.js";
import { dayKey } from "../services/reflection.js";

const DAY = 24 * 60 * 60 * 1000;
const PERIODS = [1, 7, 30, 0]; // 日数。0 は全期間
const MAX_DAYS = 31;
const MAX_RUNS = 20;
const STOPPED_AFTER_MS = 60 * 60 * 1000; // これより長く「作成中」のままなら、再起動などで止まったとみなす
const ACCOUNT_TTL_MS = 60 * 1000;

let account = null;
let accountAt = 0;

/** API キーの使用額と残り（USD）。OpenRouter 以外の送り先や、取れなかったときは null */
async function getAccount() {
  if (account && Date.now() - accountAt < ACCOUNT_TTL_MS) return account;
  const { baseURL, apiKey } = getLLMClientOptions();
  if (baseURL !== DEFAULT_LLM_BASE_URL || !apiKey) return null;
  try {
    const res = await fetch(`${baseURL}/key`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { data } = await res.json();
    account = {
      used: data.usage ?? null,
      limit: data.limit ?? null,
      remaining: data.limit_remaining ?? null,
    };
    accountAt = Date.now();
    return account;
  } catch (error) {
    console.error("[AiUsage] failed to load key status:", error.message);
    return null;
  }
}

/** Google への直接接続の状態と、期間中の費用。使っていなければ null */
async function getGoogleDirect(since) {
  const [row] = await AiUsage.aggregate([
    { $match: { at: { $gte: since }, direct: true } },
    { $group: { _id: null, count: { $sum: 1 }, cost: sumCost } },
  ]);
  const enabled = isGoogleDirectModel("google/gemini-3.8-flash");
  if (!enabled && !row) return null;
  return {
    enabled,
    paused: enabled && isGooglePaused(),
    count: row?.count ?? 0,
    cost: row?.cost ?? 0,
  };
}

const sumCost = { $sum: { $ifNull: ["$cost", 0] } };
const byDay = (field) => ({
  $dateToString: { date: field, format: "%Y-%m-%d", timezone: "+09:00" },
});

/** GET /api/admin/ai-usage?days=30 */
export const getAiUsage = async (req, res) => {
  const days = req.query.days === undefined ? 30 : Number(req.query.days);
  if (!PERIODS.includes(days)) {
    return res.status(400).json({ message: "期間の指定が正しくありません" });
  }
  const today = Date.parse(`${dayKey()}T00:00:00+09:00`);
  const since = days === 0 ? new Date(0) : new Date(today - (days - 1) * DAY);

  try {
    const [purposes, costDays, runDays, runs, first, accountNow, google] =
      await Promise.all([
        AiUsage.aggregate([
          { $match: { at: { $gte: since } } },
          {
            $group: {
              _id: {
                purpose: "$purpose",
                participant: { $ne: [{ $ifNull: ["$runId", null] }, null] },
              },
              count: { $sum: 1 },
              cost: sumCost,
              unknown: {
                $sum: { $cond: [{ $eq: ["$cost", null] }, 1, 0] },
              },
            },
          },
        ]),
        AiUsage.aggregate([
          { $match: { at: { $gte: since } } },
          {
            $group: {
              _id: byDay("$at"),
              cost: sumCost,
              participantCost: {
                $sum: {
                  $cond: [
                    { $ne: [{ $ifNull: ["$runId", null] }, null] },
                    { $ifNull: ["$cost", 0] },
                    0,
                  ],
                },
              },
            },
          },
        ]),
        ReflectionRun.aggregate([
          { $match: { startedAt: { $gte: since } } },
          { $group: { _id: byDay("$startedAt"), runs: { $sum: 1 } } },
        ]),
        ReflectionRun.find({ startedAt: { $gte: since } })
          .sort({ startedAt: -1 })
          .limit(MAX_RUNS)
          .lean(),
        AiUsage.findOne().sort({ at: 1 }).select("at").lean(),
        getAccount(),
        getGoogleDirect(since),
      ]);

    const runCosts = await AiUsage.aggregate([
      { $match: { runId: { $in: runs.map((r) => r._id) } } },
      { $group: { _id: "$runId", cost: sumCost } },
    ]);
    const costOf = new Map(runCosts.map((r) => [String(r._id), r.cost]));

    const dayRows = new Map();
    const dayRow = (day) => {
      if (!dayRows.has(day)) {
        dayRows.set(day, { day, runs: 0, cost: 0, participantCost: 0 });
      }
      return dayRows.get(day);
    };
    for (const { _id, cost, participantCost } of costDays) {
      Object.assign(dayRow(_id), { cost, participantCost });
    }
    for (const { _id, runs: count } of runDays) dayRow(_id).runs = count;

    return res.status(200).json({
      days,
      recordedSince: first?.at ?? null,
      account: accountNow,
      google,
      participantRuns: runDays.reduce((sum, d) => sum + d.runs, 0),
      purposes: purposes.map(({ _id, ...rest }) => ({ ..._id, ...rest })),
      daily: [...dayRows.values()]
        .sort((a, b) => b.day.localeCompare(a.day))
        .slice(0, MAX_DAYS),
      runs: runs.map((r) => ({
        id: String(r._id),
        startedAt: r.startedAt,
        title: r.title,
        types: r.types,
        state:
          r.state === "running" && Date.now() - r.startedAt > STOPPED_AFTER_MS
            ? "stopped"
            : r.state,
        cost: costOf.get(String(r._id)) ?? 0,
      })),
    });
  } catch (error) {
    console.error("[AiUsage] error:", error);
    return res.status(500).json({ message: "費用の集計に失敗しました" });
  }
};
