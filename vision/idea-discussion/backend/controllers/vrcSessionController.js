import mongoose from "mongoose";
import Theme from "../models/Theme.js";
import { contentDisposition } from "../services/vrc/reportExport.js";
import {
  buildSessionArchive,
  getSessionCounts,
  getSessionMonitorState,
  resetSession,
} from "../services/vrc/sessionService.js";
import { resolveTheme } from "../services/vrc/themeResolver.js";

// 管理者専用（protect + admin）。開催の状態確認・ログの ZIP ダウンロード・開催の終了（リセット）。

async function loadTheme(req, res) {
  const { themeId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(themeId)) {
    res.status(400).json({ message: "Invalid theme ID format" });
    return null;
  }
  const theme = await Theme.findById(themeId).select("title").lean();
  if (!theme) {
    res.status(404).json({ message: "Theme not found" });
    return null;
  }
  return theme;
}

// GET /api/vrc/admin/themes/:themeId/session
export const getSessionStatus = async (req, res) => {
  try {
    const theme = await loadTheme(req, res);
    if (!theme) return;
    const defaultTheme = await resolveTheme(undefined);
    const isWorldTheme =
      defaultTheme && String(defaultTheme._id) === String(theme._id);
    // ワールドが themeId 指定なしでポーリングしていれば、既定テーマ（"" キー）の記録を見る
    let monitor = getSessionMonitorState(theme._id, String(theme._id));
    if (!monitor.lastWorldPollAt && isWorldTheme)
      monitor = getSessionMonitorState(theme._id, "");
    return res.json({
      theme: { id: theme._id, title: theme.title },
      isWorldTheme: Boolean(isWorldTheme),
      counts: await getSessionCounts(theme._id),
      ...monitor,
    });
  } catch (error) {
    console.error("[VRC Session] status failed:", error);
    return res.status(500).json({ message: "Failed to load session status" });
  }
};

// GET /api/vrc/admin/themes/:themeId/archive.zip
export const downloadSessionArchive = async (req, res) => {
  try {
    const theme = await loadTheme(req, res);
    if (!theme) return;
    const renderPng = req.query.png !== "0";
    const { fileName, buffer } = await buildSessionArchive(theme._id, {
      renderPng,
    });
    res.set("Content-Disposition", contentDisposition(fileName));
    // 管理画面は別オリジン（別ポート）なので、ファイル名をブラウザ側で読めるようにする
    res.set("Access-Control-Expose-Headers", "Content-Disposition");
    res.set("Cache-Control", "no-store");
    return res.type("application/zip").send(buffer);
  } catch (error) {
    console.error("[VRC Session] archive failed:", error);
    return res.status(500).json({ message: "Failed to build archive" });
  }
};

// POST /api/vrc/admin/themes/:themeId/reset   body: { confirm: "<テーマ名>" }
export const resetSessionHandler = async (req, res) => {
  try {
    const theme = await loadTheme(req, res);
    if (!theme) return;
    // 誤操作防止: テーマ名の一致を確認してから消す
    if (req.body?.confirm !== theme.title) {
      return res
        .status(400)
        .json({ message: "確認のためテーマ名を正確に入力してください" });
    }
    const record = await resetSession(theme._id, { reason: "manual" });
    return res.json(record);
  } catch (error) {
    console.error("[VRC Session] reset failed:", error);
    return res.status(500).json({ message: "Failed to reset session" });
  }
};
