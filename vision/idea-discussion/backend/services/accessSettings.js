// [tahashika] 公開・アクセス設定の読み出しと検証（上流には無い追加）
import AccessSetting from "../models/AccessSetting.js";

export const MODES = ["normal", "event"];

export const DEFAULT_PROFILES = {
  normal: {
    chatPerIpPerMinute: 60,
    chatPerUserPerMinute: 10,
    heavyPerIpPerHour: 300,
    heavyPerUserPerHour: 60,
    heavyBlockMinutes: 60,
    topPageCacheSeconds: 30,
  },
  // 会場の Wi-Fi では全員が同じ回線に見えるので、回線ごとの上限を大きくする
  event: {
    chatPerIpPerMinute: 600,
    chatPerUserPerMinute: 10,
    heavyPerIpPerHour: 0, // 会場全体が止まらないように、回線ごとの 2 段階目は使わない
    heavyPerUserPerHour: 100,
    heavyBlockMinutes: 10,
    topPageCacheSeconds: 10,
  },
};

export const LIMITS = {
  chatPerIpPerMinute: 10000,
  chatPerUserPerMinute: 1000,
  heavyPerIpPerHour: 100000,
  heavyPerUserPerHour: 10000,
  heavyBlockMinutes: 1440,
  topPageCacheSeconds: 600,
};

// 参加者のボタンによるレポートの作り直し（services/reflection.js）
export const DEFAULT_REFLECTION = { minOpinions: 3, questionsPerDay: 3 };
export const REFLECTION_LIMITS = {
  minOpinions: { min: 1, max: 100 },
  questionsPerDay: { min: 0, max: 100 },
};

// 0 が「制限なし」にならない項目の最小値
const MINIMUMS = { heavyBlockMinutes: 1 };

const cleanProfile = (stored, defaults) =>
  Object.fromEntries(
    Object.keys(defaults).map((k) => [
      k,
      Number.isInteger(stored?.[k]) ? stored[k] : defaults[k],
    ])
  );

/** DB の値に既定値を補う（未保存なら既定値だけ） */
export function normalizeSettings(doc) {
  return {
    mode: MODES.includes(doc?.mode) ? doc.mode : "normal",
    eventUntil: doc?.eventUntil ? new Date(doc.eventUntil) : null,
    searchIndex: doc?.searchIndex !== false,
    normal: cleanProfile(doc?.normal, DEFAULT_PROFILES.normal),
    event: cleanProfile(doc?.event, DEFAULT_PROFILES.event),
    reflection: cleanProfile(doc?.reflection, DEFAULT_REFLECTION),
    updatedAt: doc?.updatedAt || null,
  };
}

/** いま効いているモード。イベントの終了時刻を過ぎていれば通常 */
export function effectiveMode(settings, now = Date.now()) {
  if (settings.mode !== "event") return "normal";
  if (settings.eventUntil && settings.eventUntil.getTime() <= now) {
    return "normal";
  }
  return "event";
}

/** 管理画面からの入力を検証する。問題があれば { error } */
export function parseSettingsInput(body, now = Date.now()) {
  const value = {};
  if (!MODES.includes(body?.mode)) return { error: "モードが正しくありません" };
  value.mode = body.mode;
  if (typeof body.searchIndex !== "boolean") {
    return { error: "検索の設定が正しくありません" };
  }
  value.searchIndex = body.searchIndex;
  value.eventUntil = null;
  if (body.mode === "event" && body.eventUntil) {
    const until = new Date(body.eventUntil);
    if (Number.isNaN(until.getTime())) {
      return { error: "終了時刻が正しくありません" };
    }
    if (until.getTime() <= now) {
      return { error: "終了時刻には、今より後の時刻を指定してください" };
    }
    value.eventUntil = until;
  }
  for (const mode of MODES) {
    value[mode] = {};
    for (const [k, max] of Object.entries(LIMITS)) {
      const n = body[mode]?.[k];
      const min = MINIMUMS[k] || 0;
      if (!Number.isInteger(n) || n < min || n > max) {
        return { error: `数値は ${min}〜${max} の整数で入力してください` };
      }
      value[mode][k] = n;
    }
  }
  // 更新前から開いていた管理画面は送ってこない。そのときは保存済みの値を変えない
  if (body.reflection !== undefined) {
    value.reflection = {};
    for (const [k, { min, max }] of Object.entries(REFLECTION_LIMITS)) {
      const n = body.reflection?.[k];
      if (!Number.isInteger(n) || n < min || n > max) {
        return {
          error: `レポートの更新の数値は ${min}〜${max} の整数で入力してください`,
        };
      }
      value.reflection[k] = n;
    }
  }
  return { value };
}

const CACHE_MS = 10 * 1000;
let cached = null;
let cachedAt = 0;

export function clearAccessSettingsCache() {
  cached = null;
}

export async function getAccessSettings() {
  if (cached && Date.now() - cachedAt < CACHE_MS) return cached;
  try {
    cached = normalizeSettings(
      await AccessSetting.findOne({ key: "global" }).lean()
    );
  } catch (error) {
    // 設定が読めなくてもサイトは止めない（直前の値か既定値で続ける）
    console.error("[Access] settings unavailable:", error.message);
    cached = cached || normalizeSettings(null);
  }
  cachedAt = Date.now();
  return cached;
}

/** いま効いている値（モードに応じた制限） */
export async function getActiveProfile() {
  const s = await getAccessSettings();
  return s[effectiveMode(s)];
}
