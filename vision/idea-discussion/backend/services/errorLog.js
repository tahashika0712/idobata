// [tahashika] エラーコードと、直近のエラーの記録（上流には無い追加）
// 利用者の画面に出すコードと、管理画面「エラー確認」に出す内容をここで決める。
// コードの意味と対処は vision/admin/src/pages/ErrorMonitor.tsx の一覧と揃えること。
// 記録はメモリ上だけ（バックエンドを再起動すると消える）。会話の内容は記録しない。

const HOUR = 60 * 60 * 1000;
const TEN_MINUTES = 10 * 60 * 1000;
const MAX_EVENTS = 5000;
let events = []; // { at, code, where, detail, user }

/** AI（OpenRouter）の呼び出しエラー → コード */
export function llmErrorCode(error) {
  const status = Number(error?.status) || 0;
  const message = String(error?.message || "");
  if (status === 402) return "A1";
  if (status === 403 && /limit|credit|quota/i.test(message)) return "A1";
  if (status === 401 || status === 403) return "A2";
  if (status === 429) return "A3";
  if (status === 400 || status === 404 || status === 422) return "A5";
  if (/empty content|valid JSON/i.test(message)) return "A6";
  return "A4"; // 5xx・通信エラー・その他
}

/** API キーなどを隠し、長さを切る */
const cleanDetail = (detail) =>
  String(detail || "")
    .replace(/sk-[\w-]{6,}/g, "sk-***")
    .replace(/\b(AIza|AQ\.)[\w-]{6,}/g, "$1***") // Google の API キー
    .replace(/Raw response:[\s\S]*/i, "")
    .slice(0, 200);

export function recordError({ code, where, detail, user }, now = Date.now()) {
  events.push({
    at: now,
    code,
    where,
    detail: cleanDetail(detail),
    user: typeof user === "string" ? user.slice(0, 100) : null,
  });
  if (events.length > MAX_EVENTS) events = events.slice(-MAX_EVENTS);
}

/** 直近 1 時間のまとめ。利用者 ID は人数を数えるためだけに使い、外には出さない */
export function errorSummary(now = Date.now()) {
  events = events.filter((e) => now - e.at < HOUR);
  const groups = new Map();
  for (const e of events) {
    let g = groups.get(e.code);
    if (!g) {
      g = { code: e.code, lastHour: 0, lastTenMinutes: 0, users: new Set() };
      groups.set(e.code, g);
    }
    g.lastHour += 1;
    if (now - e.at < TEN_MINUTES) g.lastTenMinutes += 1;
    if (e.user) g.users.add(e.user);
    g.lastAt = e.at;
    if (e.detail) g.lastDetail = e.detail;
  }
  return {
    now,
    groups: [...groups.values()]
      .map((g) => ({ ...g, users: g.users.size }))
      .sort((a, b) => b.lastAt - a.lastAt),
    recent: events
      .slice(-50)
      .reverse()
      .map(({ user, ...e }) => e),
  };
}

export function clearErrorLog() {
  events = [];
}
