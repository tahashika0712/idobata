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
const PROGRESS_MILESTONES = [
  { seq: 3, at: 50, text: "レポート生成、50%を超過。" },
  { seq: 4, at: 90, text: "最終整合を実行中。" },
];
export const RESULT_SEQ_BASE = 10;

// themeId -> event（プロセス内メモリ。再起動で消えてよい一時的な演出データ）
const events = new Map();
const recentDurations = [];
let counter = 0;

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
  e.maxProgress = 100;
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
  if (progress > event.maxProgress) event.maxProgress = progress;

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
  for (const m of PROGRESS_MILESTONES) {
    if (event.maxProgress >= m.at && event.status !== "failed") lines.push({ seq: m.seq, text: m.text });
  }
  if (event.status === "done") {
    lines.push({ seq: 5, text: "レポート生成、完了。結果の概要を伝達します。" });
    event.resultLines.forEach((text, i) => lines.push({ seq: RESULT_SEQ_BASE + i, text }));
  } else if (event.status === "failed") {
    lines.push({ seq: 5, text: "統合処理を完了できませんでした。主催者の再実行を待機します。" });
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
