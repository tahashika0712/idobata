// [tahashika] 管理画面「公開・アクセス設定」の API（上流には無い追加）
import {
  blockedLastHour,
  releaseAll,
  stoppedNow,
} from "../middleware/accessControl.js";
import AccessSetting from "../models/AccessSetting.js";
import {
  DEFAULT_PROFILES,
  DEFAULT_REFLECTION,
  LIMITS,
  REFLECTION_LIMITS,
  clearAccessSettingsCache,
  effectiveMode,
  getAccessSettings,
  parseSettingsInput,
} from "../services/accessSettings.js";
import { errorSummary } from "../services/errorLog.js";
import { usedToday } from "../services/reflection.js";

async function payload() {
  const settings = await getAccessSettings();
  return {
    settings,
    activeMode: effectiveMode(settings),
    defaults: DEFAULT_PROFILES,
    limits: LIMITS,
    blockedLastHour: blockedLastHour(),
    stoppedNow: stoppedNow(),
    reflection: {
      defaults: DEFAULT_REFLECTION,
      limits: REFLECTION_LIMITS,
      usedToday: await usedToday(),
    },
  };
}

/** GET /api/admin/access-settings */
export const getAccess = async (req, res) => {
  res.status(200).json(await payload());
};

/** PUT /api/admin/access-settings */
export const updateAccess = async (req, res) => {
  const { value, error } = parseSettingsInput(req.body);
  if (error) return res.status(400).json({ message: error });
  try {
    await AccessSetting.findOneAndUpdate(
      { key: "global" },
      { $set: value },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
    );
    clearAccessSettingsCache();
    console.log("[Access] settings updated:", JSON.stringify(value));
    return res.status(200).json(await payload());
  } catch (e) {
    console.error("[Access] update error:", e);
    return res.status(500).json({ message: "設定の保存に失敗しました" });
  }
};

/** POST /api/admin/access-settings/release … 送信を止めている人・回線をすべて解除する */
export const releaseStopped = async (req, res) => {
  releaseAll();
  res.status(200).json(await payload());
};

/** GET /api/admin/access-settings/errors … 管理画面「エラー確認」 */
export const getErrors = (req, res) => {
  res.status(200).json(errorSummary());
};

/** GET /api/search-visibility … nginx が利用者画面を返すたびに問い合わせ、X-Robots-Tag を付ける */
export const searchVisibility = async (req, res) => {
  const { searchIndex } = await getAccessSettings();
  if (!searchIndex) res.set("X-Robots-Tag", "noindex, nofollow");
  res.status(204).end();
};
