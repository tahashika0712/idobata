// アクセスログ 1 行を、集計用のイベントに変換する
import { createHmac } from "node:crypto";

const BOT_UA =
  /bot\b|crawl|spider|slurp|curl|wget|powershell|python|^node|undici|axios|go-http|okhttp|headless|monitor|preview|facebookexternalhit|scan/i;
const ID = "[0-9a-f]{24}";
const RE_USER = /^\/api\/users\/([^/]+)$/;
const RE_THEME = new RegExp(`^/api/themes/(${ID})/detail$`);
const RE_QUESTION = new RegExp(`^/api/themes/${ID}/questions/(${ID})/details$`);
const RE_CHAT = /^\/api\/themes\/[^/]+\/chat\/messages$/;
// チュートリアルを始めたときに、画面が 1 回読み込む
const TUTORIAL_START = "/api/tutorial";
// チュートリアルでの発言。本物のチャットとは分けて数える。backend の services/tutorial.js（TUTORIAL_THEME_ID）と揃えること
const TUTORIAL_CHAT = "/api/themes/7475746f7269616c00000001/chat/messages";
const RE_LIKE = /^\/api\/likes\/[^/]+\/[^/]+$/;

export const hash = (salt, s) =>
  createHmac("sha256", salt).update(s).digest("base64url").slice(0, 16);

// gateway.conf の stats_json 形式
export function parseJsonLine(line) {
  try {
    const r = JSON.parse(line);
    return {
      ts: Math.round(Number(r.t) * 1000),
      admin: r.port === "81",
      ip: r.ip,
      method: r.m,
      path: r.u,
      userId: r.uid,
      status: Number(r.s),
      ua: r.ua,
      noStats: r.ns === "1",
    };
  } catch {
    return null;
  }
}

const isBot = (ua) => !ua || ua === "-" || BOT_UA.test(ua);

// 数えないもの（管理画面・このPCからの直接アクセス・動作確認・ボット・無関係なリクエスト）は null
export function toEvent(r) {
  if (!r || !Number.isFinite(r.ts) || r.admin || !r.ip || r.noStats)
    return null;
  if (isBot(r.ua)) return null;
  const ok = (r.status >= 200 && r.status < 300) || r.status === 304;
  const base = {
    ts: r.ts,
    client: `${r.ip}|${r.ua}`,
    userId: r.userId || "",
    page: "",
  };
  let m;
  if (r.method === "GET" && ok) {
    m = RE_USER.exec(r.path);
    if (m) return { ...base, kind: "visit", userId: m[1] };
    if (r.path === "/api/top-page-data")
      return { ...base, kind: "view", page: "top" };
    if (r.path === TUTORIAL_START) return { ...base, kind: "tutorial" };
    m = RE_THEME.exec(r.path);
    if (m) return { ...base, kind: "view", page: `theme:${m[1]}` };
    m = RE_QUESTION.exec(r.path);
    if (m) return { ...base, kind: "view", page: `question:${m[1]}` };
  }
  if (r.method === "POST") {
    if (r.path === TUTORIAL_CHAT)
      return ok ? { ...base, kind: "tutorialchat" } : null;
    if (RE_CHAT.test(r.path))
      return { ...base, kind: ok ? "chat" : "chatfail" };
    if (RE_LIKE.test(r.path) && ok) return { ...base, kind: "like" };
  }
  return null;
}

// ボットのアクセスと、エラーになったリクエスト（管理画面も含む）の記録。訪問者などの統計には数えない。
// このPCからの直接アクセスは対象外
export function toRecord(r) {
  if (!r || !Number.isFinite(r.ts) || !r.ip) return null;
  const bot = isBot(r.ua);
  if (!bot && !(r.status >= 400)) return null;
  return {
    ts: r.ts,
    kind: bot ? "bot" : "error",
    site: r.admin ? "admin" : "user",
    method: String(r.method).slice(0, 10),
    // 端末 ID はそのまま残さない
    path: String(r.path)
      .replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, ":uid")
      .slice(0, 300),
    status: r.status,
    ua: (r.ua ?? "").slice(0, 300),
    client: `${r.ip}|${r.ua}`,
  };
}
