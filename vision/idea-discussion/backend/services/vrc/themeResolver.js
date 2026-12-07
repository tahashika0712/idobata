import mongoose from "mongoose";
import Theme from "../../models/Theme.js";

/**
 * VRChat 連携で扱うテーマを決める。
 * themeId 指定 > 環境変数 VRC_TARGET_THEME_ID > 有効なテーマのうち最新。
 */
export async function resolveTheme(themeIdParam) {
  const candidate = themeIdParam || process.env.VRC_TARGET_THEME_ID;
  if (candidate) {
    if (!mongoose.Types.ObjectId.isValid(candidate)) return null;
    return Theme.findById(candidate).select("title").lean();
  }
  return Theme.findOne({ isActive: true })
    .sort({ createdAt: -1 })
    .select("title")
    .lean();
}
