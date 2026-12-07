// 統合 AI「ホモノイア」の発話イベント。
// 管理画面で「意見まとめレポート」の生成を押すと、生成の開始・進捗・結果概要を
// world-state の synthesis フィールドで VRChat ワールドに流す（ワールドはポーリングで拾う）。
//
// 名前の由来: 古代ギリシャ語 ὁμόνοια（homonoia）= ὁμός「同じ」+ νοῦς「心・知性」。
// ポリスの市民が「何が共同体にとって善いか」について心を一つにする状態を指し、
// アリストテレスは『ニコマコス倫理学』でこれを「政治的な友愛」と呼んだ。
// 個々人が壁打ち AI と交わした対話を束ね、一つの知性として語り返す存在として名付けた。
import { VRC_LIMITS, truncate } from "./vrcConfig.js";

export const SYNTH_NAME = process.env.VRC_SYNTH_NAME || "ホモノイア";

// 進捗率はレポート生成 LLM の応答待ち時間から推定する（LLM 側は進捗を返さないため）
const DEFAULT_EXPECTED_MS = 75_000;
const MAX_GENERATING_PROGRESS = 95;

// seq の割り当て（ワールドは前回より大きい seq だけを話すので、時系列順に並ぶようにする）
//   1-2: 開始 / 3-6: 進捗の節目 / 7-8: 想定超過 / 9: 完了・失敗 / 10-: 結果概要
export const DONE_SEQ = 9;
export const RESULT_SEQ_BASE = 10;

// 生成にかかりそうな時間に応じて、話す節目の数を変える（短ければ省略、長ければ細かく）
const MILESTONE_PLANS = [
  { maxExpectedMs: 20_000, points: [] },
  { maxExpectedMs: 60_000, points: [50] },
  { maxExpectedMs: Infinity, points: [25, 50, 75, 90] },
];
const MILESTONE_TEXTS = {
  25: ["レポート生成、25%に到達。", "統合処理、初期段階を通過。", "進捗、25%。論点の抽出を継続中。"],
  50: ["レポート生成、50%を超過。", "統合処理、半分を通過。", "進捗、50%。意見の対応関係を整理中。"],
  75: ["レポート生成、75%に到達。", "統合処理、終盤に移行。", "進捗、75%。結論の構成を開始。"],
  90: ["最終整合を実行中。", "レポート生成、90%を超過。最終確認中。", "進捗、90%。出力を整えています。"],
};
const OVERTIME = [
  { seq: 7, ratio: 1.3, text: "想定時間を超過。処理を継続します。" },
  { seq: 8, ratio: 2.0, text: "統合に時間を要しています。完了まで待機してください。" },
];

// themeId -> event（プロセス内メモリ。再起動で消えてよい一時的な演出データ）
const events = new Map();
const recentDurations = [];
let counter = 0;

/** 開催のリセット時に、そのテーマの発話イベントを消す */
export function clearSynthesisEvent(themeId) {
  events.delete(String(themeId));
}

export function resetSynthesisState() {
  events.clear();
  recentDurations.length = 0;
}

function expectedDurationMs() {
  if (recentDurations.length === 0) return DEFAULT_EXPECTED_MS;
  return recentDurations.reduce((a, b) => a + b, 0) / recentDurations.length;
}

export function startSynthesis({
  themeId,
  questionId,
  questionText,
  problemCount = 0,
  solutionCount = 0,
  participantCount = 0,
  now = Date.now(),
}) {
  counter += 1;
  const event = {
    id: `${now.toString(36)}-${counter}`,
    themeId: String(themeId),
    questionId: String(questionId),
    question: truncate(questionText || "", VRC_LIMITS.maxReportQuestion),
    problemCount,
    solutionCount,
    participantCount,
    status: "generating",
    startedAt: now,
    finishedAt: null,
    expectedMs: expectedDurationMs(),
    maxProgress: 0,
    overtimeReached: 0,
    resultLines: [],
  };
  events.set(event.themeId, event);
  return event;
}

function findEvent(themeId, id) {
  const e = events.get(String(themeId));
  return e && e.id === id ? e : null;
}

export function completeSynthesis(themeId, id, lines, now = Date.now()) {
  const e = findEvent(themeId, id);
  if (!e) return null;
  e.status = "done";
  e.finishedAt = now;
  // maxProgress はここで 100 にしない。生成中に world-state で配信済みの節目だけを残し、
  // 想定より早く終わったときに未到達の節目（50%・75%…）が完了と同時にまとめて読み上げられないようにする。
  e.resultLines = sanitizeLines(lines);
  recentDurations.push(now - e.startedAt);
  if (recentDurations.length > 5) recentDurations.shift();
  return e;
}

export function failSynthesis(themeId, id, now = Date.now()) {
  const e = findEvent(themeId, id);
  if (!e) return null;
  e.status = "failed";
  e.finishedAt = now;
  return e;
}

export function getSynthesisEvent(themeId) {
  return events.get(String(themeId)) || null;
}

export function sanitizeLines(lines) {
  if (!Array.isArray(lines)) return [];
  return lines
    .filter((l) => typeof l === "string")
    .map((l) => truncate(l.replace(/\s+/g, " "), VRC_LIMITS.maxSynthesisLine))
    .filter((l) => l.length > 0)
    .slice(0, VRC_LIMITS.maxSynthesisLines);
}

/** イベント ID から決まる安定した選択（同じイベント中は言い回しが変わらない） */
function pick(list, key) {
  let h = 0;
  for (const ch of String(key)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return list[h % list.length];
}

export function milestonePlan(expectedMs) {
  return MILESTONE_PLANS.find((p) => expectedMs <= p.maxExpectedMs).points;
}

export function estimateProgress(event, now = Date.now()) {
  if (event.status !== "generating") return event.status === "done" ? 100 : event.maxProgress;
  const ratio = (now - event.startedAt) / Math.max(1, event.expectedMs);
  return Math.min(MAX_GENERATING_PROGRESS, Math.max(0, Math.floor(ratio * 100)));
}

/**
 * world-state に載せる形にする。lines は seq の昇順で、ワールドは前回より大きい seq だけを読み上げる。
 * 進捗の節目は一度超えたら残し続ける（遅れて受け取ったクライアントも順番に話せるように）。
 */
export function buildSynthesisView(event, now = Date.now()) {
  if (!event) return null;
  const progress = estimateProgress(event, now);
  if (event.status === "generating") {
    // 節目の到達は生成中にだけ記録する（完了後の 100% で未到達の節目を出さない）
    if (progress > event.maxProgress) event.maxProgress = progress;
    const ratio = (now - event.startedAt) / Math.max(1, event.expectedMs);
    for (const o of OVERTIME) {
      if (ratio >= o.ratio && (event.overtimeReached || 0) < o.seq) event.overtimeReached = o.seq;
    }
  }

  const lines = [];
  lines.push({
    seq: 1,
    text: `${SYNTH_NAME}、統合プロセスを開始します。対象の問い、「${event.question}」。`,
  });
  const people = event.participantCount > 0 ? `、参加者${event.participantCount}名の対話` : "";
  lines.push({
    seq: 2,
    text: `参照データ、課題${event.problemCount}件、解決案${event.solutionCount}件${people}。`,
  });
  milestonePlan(event.expectedMs).forEach((at, i) => {
    if (event.maxProgress >= at) lines.push({ seq: 3 + i, text: pick(MILESTONE_TEXTS[at], event.id) });
  });
  for (const o of OVERTIME) {
    if ((event.overtimeReached || 0) >= o.seq) lines.push({ seq: o.seq, text: o.text });
  }
  if (event.status === "done") {
    lines.push({ seq: DONE_SEQ, text: "レポート生成、完了。結果の概要を伝達します。" });
    event.resultLines.forEach((text, i) => lines.push({ seq: RESULT_SEQ_BASE + i, text }));
  } else if (event.status === "failed") {
    lines.push({ seq: DONE_SEQ, text: "統合処理を完了できませんでした。主催者の再実行を待機します。" });
  }

  return {
    id: event.id,
    name: SYNTH_NAME,
    status: event.status,
    progress,
    question: event.question,
    ageSec: Math.max(0, Math.round((now - event.startedAt) / 1000)),
    lines,
  };
}

const MOCK_PERIOD_SEC = 120;
const MOCK_GENERATING_SEC = 30;
const MOCK_RESULT_LINES = [
  "参加者8名の意見は、匿名性を重視する立場と、発言への責任を重視する立場の二極に分かれています。",
  "Soraさんは、まず本音を言える匿名の場が必要だと述べています。",
  "Renさんは、導入前に透明性と説明責任のルールを定めるべきだとしています。",
  "両者は対立していません。段階的な実名化という案が、二つの立場をつなぐ候補として観測されました。",
  "未解決の論点は一つ。最終的な責任を誰が持つのか、です。",
  "参加者の皆さんに問います。その責任を、誰に託しますか。",
];

/** ?mock=1 用。120 秒周期で「生成中（30秒）→ 完了」を繰り返す。 */
export function buildMockSynthesis(now = Date.now()) {
  const t = Math.floor(now / 1000);
  const cycle = Math.floor(t / MOCK_PERIOD_SEC);
  const age = t % MOCK_PERIOD_SEC;
  const startedAt = (t - age) * 1000;
  const event = {
    id: `mock-${cycle}`,
    question: "匿名性と責任のバランス",
    problemCount: 12,
    solutionCount: 7,
    participantCount: 8,
    status: age < MOCK_GENERATING_SEC ? "generating" : "done",
    startedAt,
    expectedMs: MOCK_GENERATING_SEC * 1000,
    maxProgress: age < MOCK_GENERATING_SEC ? 0 : 100,
    resultLines: MOCK_RESULT_LINES,
  };
  return buildSynthesisView(event, now);
}
