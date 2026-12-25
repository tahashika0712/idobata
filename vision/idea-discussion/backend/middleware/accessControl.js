// [tahashika] チャットの回数制限と、トップページデータの使い回し（上流には無い追加）
// 値は管理画面「公開・アクセス設定」で変えられる。
import { getActiveProfile } from "../services/accessSettings.js";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const windows = new Map(); // キー → { until, count }（1 分・1 時間ごとの送信数）
const stops = new Map(); // キー → 送信を止める終わりの時刻（2 段階目）
let blockedAt = []; // 直近 1 時間に断った時刻

const countOf = (key, now) => {
  const w = windows.get(key);
  return w && w.until > now ? w.count : 0;
};

function add(key, ms, now) {
  const w = windows.get(key);
  if (w && w.until > now) w.count += 1;
  else windows.set(key, { until: now + ms, count: 1 });
}

function sweep(now) {
  if (windows.size > 5000) {
    for (const [k, w] of windows) if (w.until <= now) windows.delete(k);
  }
  for (const [k, until] of stops) if (until <= now) stops.delete(k);
}

/** IPv6 は 1 回線に大量の番号が割り当てられるので、先頭 64 ビットで 1 回線とみなす */
export function lineKey(ip) {
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.split("::");
  const h = head ? head.split(":") : [];
  if (tail === undefined) return h.slice(0, 4).join(":");
  const t = tail ? tail.split(":") : [];
  const zeros = Array(Math.max(0, 8 - h.length - t.length)).fill("0");
  return [...h, ...zeros, ...t].slice(0, 4).join(":");
}

export function blockedLastHour(now = Date.now()) {
  blockedAt = blockedAt.filter((t) => now - t < HOUR);
  return blockedAt.length;
}

/** いま 2 段階目で止めている数 */
export function stoppedNow(now = Date.now()) {
  sweep(now);
  const keys = [...stops.keys()];
  return {
    users: keys.filter((k) => k.startsWith("user:")).length,
    lines: keys.filter((k) => k.startsWith("ip:")).length,
  };
}

/** 止めている人・回線をすべて解除し、回数も数え直す */
export function releaseAll() {
  windows.clear();
  stops.clear();
}

export function resetAccessControl() {
  releaseAll();
  blockedAt = [];
}

/**
 * チャット送信の回数制限。断った送信は回数に数えない。
 *   1 段階目: 1 分の上限。最長 1 分待てばまた送れる
 *   2 段階目: 1 時間の上限。超えたら heavyBlockMinutes 分のあいだ送れない
 * CF-Connecting-IP は Cloudflare が必ず上書きするので偽装できない。
 * ヘッダが無い = サーバーの PC からの直接アクセスなので、回線ごとの制限はかけない。
 */
export async function chatRateLimit(req, res, next) {
  if (req.method !== "POST") return next();
  const p = await getActiveProfile();
  const now = Date.now();
  sweep(now);

  const ip = req.get("cf-connecting-ip");
  const userId = req.body?.userId;
  const senders = [];
  if (typeof userId === "string") {
    senders.push({
      key: `user:${userId.slice(0, 100)}`,
      perMinute: p.chatPerUserPerMinute,
      perHour: p.heavyPerUserPerHour,
    });
  }
  if (ip) {
    senders.push({
      key: `ip:${lineKey(ip)}`,
      perMinute: p.chatPerIpPerMinute,
      perHour: p.heavyPerIpPerHour,
    });
  }

  const refuse = (seconds, code, message) => {
    if (blockedAt.length < 100000) blockedAt.push(now);
    res.set("Retry-After", String(seconds));
    return res.status(429).json({ error: message, code });
  };

  for (const s of senders) {
    if (!s.perHour) continue; // 2 段階目を使わない設定に変えたら、止めていた人も送れる
    if (!stops.has(s.key) && countOf(`h:${s.key}`, now) >= s.perHour) {
      stops.set(s.key, now + p.heavyBlockMinutes * MINUTE);
      windows.delete(`h:${s.key}`); // 解除後は数え直す
      console.warn(
        `[Access] heavy sender stopped for ${p.heavyBlockMinutes} min (${s.key.split(":")[0]})`
      );
    }
    if (stops.has(s.key)) {
      const ms = stops.get(s.key) - now;
      return refuse(
        Math.ceil(ms / 1000),
        s.key.startsWith("ip:") ? "L4" : "L3",
        `短い時間に多くのメッセージが送られたため、送信を一時的に止めています。約${Math.ceil(ms / MINUTE)}分後に、もう一度送ってください。`
      );
    }
  }
  for (const s of senders) {
    if (s.perMinute && countOf(`m:${s.key}`, now) >= s.perMinute) {
      return refuse(
        60,
        s.key.startsWith("ip:") ? "L2" : "L1",
        "送信が多すぎます。1分ほど待ってから、もう一度送ってください。"
      );
    }
  }
  for (const s of senders) {
    add(`m:${s.key}`, MINUTE, now);
    add(`h:${s.key}`, HOUR, now);
  }
  return next();
}

/** GET の 200 応答を、設定の秒数だけ全員で使い回す。作成中に来た人は同じ結果を待つ */
export function sharedResponse() {
  let entry = null; // { body, at }
  let pending = null;
  return async (req, res, next) => {
    if (req.method !== "GET") return next();
    const { topPageCacheSeconds } = await getActiveProfile();
    if (!topPageCacheSeconds) return next();
    if (entry && Date.now() - entry.at < topPageCacheSeconds * 1000) {
      return res.type("json").send(entry.body);
    }
    if (pending) {
      const r = await pending;
      return res.status(r.status).type("json").send(r.body);
    }
    let done;
    pending = new Promise((resolve) => {
      done = resolve;
    });
    const finish = (status, body) => {
      if (status === 200) entry = { body, at: Date.now() };
      pending = null;
      done({ status, body });
    };
    res.json = (data) => {
      const body = JSON.stringify(data);
      finish(res.statusCode, body);
      return res.type("json").send(body);
    };
    return next();
  };
}
