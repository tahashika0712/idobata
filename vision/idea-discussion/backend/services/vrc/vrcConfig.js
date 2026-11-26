// VRChat 連携の設定値。軸ラベルは LLM プロンプトと world-state レスポンスの両方で共有する。

export const VRC_LIMITS = Object.freeze({
  maxKeyIssues: 5,
  maxParticipants: 32,
  maxStanceLabel: 15,
  maxShortSummary: 60,
  maxIssueTitle: 40,
  maxIssueSummary: 80,
  maxThemeTitle: 60,
  maxDisplayName: 64,
  // ホワイトボード用レポート（いどばたの「意見まとめレポート」= ReportExample）
  maxReports: 3,
  maxReportQuestion: 60,
  maxReportIntro: 160,
  maxReportItems: 4,
  maxReportItemTitle: 30,
  maxReportItemDesc: 90,
  // 統合 AI の発話（1文あたりの文字数と文数）
  maxSynthesisLine: 80,
  maxSynthesisLines: 7,
  maxBytes: 16 * 1024,
});

export const VRC_CACHE_TTL_MS = 3000;

export function getAxisLabels() {
  return {
    xNegative: process.env.VRC_AXIS_X_NEGATIVE || "慎重・規制重視",
    xPositive: process.env.VRC_AXIS_X_POSITIVE || "技術・改革推進",
    zNegative: process.env.VRC_AXIS_Z_NEGATIVE || "個人の自由・自律",
    zPositive: process.env.VRC_AXIS_Z_POSITIVE || "全体の調和・安全",
  };
}

export function clamp(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.min(max, Math.max(min, n));
}

/** 文字数（コードポイント単位）で切り詰める。絵文字や日本語の途中で壊さない。 */
export function truncate(text, max) {
  if (typeof text !== "string") return "";
  const chars = Array.from(text.trim());
  return chars.length <= max ? chars.join("") : chars.slice(0, max).join("");
}

/** VRChat 表示名として受け付ける形に正規化する。不正なら null。 */
export function normalizeVrcDisplayName(name) {
  if (typeof name !== "string") return null;
  // 制御文字を除去
  const cleaned = Array.from(name)
    .filter((ch) => {
      const code = ch.codePointAt(0);
      return code >= 0x20 && code !== 0x7f;
    })
    .join("")
    .trim();
  if (!cleaned) return null;
  return truncate(cleaned, VRC_LIMITS.maxDisplayName);
}
