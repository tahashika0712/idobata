import { useCallback, useEffect, useState } from "react";
import type { FC } from "react";
import {
  type VrcSessionReset,
  type VrcSessionStatus,
  apiClient,
} from "../../services/api/apiClient";

// VRChat 開催の管理: 状態の確認、ログ（ZIP）の保存、開催の終了（リセット）。

const DELETED_LABELS: Record<string, string> = {
  threads: "対話",
  participants: "参加者の立ち位置",
  problems: "課題",
  solutions: "解決案",
  links: "問いとの紐付け",
  opinionReports: "意見まとめ",
  debateReports: "論点まとめ",
  visualReports: "イラスト要約",
  digestDrafts: "ダイジェスト",
  policyDrafts: "政策ドラフト",
  likes: "いいね",
  users: "参加者ユーザー",
};

function formatTime(iso: string | null) {
  if (!iso) return "なし";
  return new Date(iso).toLocaleString("ja-JP");
}

function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const VrcSessionPanel: FC<{ themeId: string; themeTitle: string }> = ({
  themeId,
  themeTitle,
}) => {
  const [status, setStatus] = useState<VrcSessionStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [includePng, setIncludePng] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saveBeforeReset, setSaveBeforeReset] = useState(true);
  const [confirmText, setConfirmText] = useState("");
  const [resetting, setResetting] = useState(false);
  const [resetResult, setResetResult] = useState<VrcSessionReset | null>(null);

  const load = useCallback(async () => {
    const result = await apiClient.getVrcSessionStatus(themeId);
    result.match(
      (data) => {
        setStatus(data);
        setError(null);
      },
      (e) => setError(`開催の状態を取得できませんでした: ${e.message}`)
    );
  }, [themeId]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 15_000);
    return () => clearInterval(timer);
  }, [load]);

  const download = async () => {
    setDownloading(true);
    setError(null);
    const result = await apiClient.downloadVrcSessionArchive(themeId, {
      png: includePng,
    });
    setDownloading(false);
    return result.match(
      ({ blob, fileName }) => {
        saveBlob(blob, fileName);
        return true;
      },
      (e) => {
        setError(`ログの保存に失敗しました: ${e.message}`);
        return false;
      }
    );
  };

  const endSession = async () => {
    if (saveBeforeReset && !(await download())) return; // 保存できなければ消さない
    setResetting(true);
    const result = await apiClient.resetVrcSession(themeId, confirmText);
    setResetting(false);
    result.match(
      (data) => {
        setResetResult(data);
        setConfirmOpen(false);
        setConfirmText("");
        load();
      },
      (e) => setError(`開催を終了できませんでした: ${e.message}`)
    );
  };

  const c = status?.counts;

  return (
    <div className="mt-8 border-t pt-6">
      <h2 className="text-xl font-bold mb-2">開催の管理（VRChat）</h2>
      <p className="text-sm text-gray-600 mb-4">
        開催ごとに、対話・参加者・抽出した意見・レポートをリセットします。テーマと問いは残るので、次の開催でそのまま使えます。
      </p>

      {error && (
        <div className="bg-red-100 text-red-700 p-3 rounded mb-4">{error}</div>
      )}

      {status && c && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4 text-sm">
          <Stat label="参加者" value={`${c.participants}人`} />
          <Stat label="対話" value={`${c.threads}件（${c.messages}発言）`} />
          <Stat
            label="課題 / 解決案"
            value={`${c.problems} / ${c.solutions}`}
          />
          <Stat label="レポート" value={`${c.reports}件`} />
          <Stat
            label="ワールドの最終接続"
            value={formatTime(status.lastWorldPollAt)}
          />
          <Stat
            label="自動リセット"
            value={
              status.autoResetIdleMin > 0
                ? `ワールドが空になって${status.autoResetIdleMin}分後`
                : "無効"
            }
          />
          <Stat
            label="自動リセット前のログ保存"
            value={status.archiveDir ? status.archiveDir : "しない"}
          />
          <Stat
            label="前回のリセット"
            value={
              status.lastReset
                ? `${formatTime(status.lastReset.at)}（${status.lastReset.reason.startsWith("auto") ? "自動" : "手動"}）`
                : "なし"
            }
          />
        </div>
      )}
      {status && !status.isWorldTheme && (
        <p className="text-sm text-amber-700 mb-4">
          このテーマは、ワールドが既定で表示しているテーマではありません（自動リセットは、ワールドが表示しているテーマに対して働きます）。
        </p>
      )}

      <div className="flex flex-wrap items-center gap-4 mb-4">
        <button
          type="button"
          onClick={download}
          disabled={downloading}
          className="px-4 py-2 bg-primary text-primary-foreground rounded hover:bg-primary/90 disabled:opacity-60"
        >
          {downloading ? "ログを作成中…" : "ログをZIPでダウンロード"}
        </button>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={includePng}
            onChange={(e) => setIncludePng(e.target.checked)}
          />
          レポートの画像（PNG）も含める
        </label>
      </div>

      {!confirmOpen ? (
        <button
          type="button"
          onClick={() => {
            setConfirmOpen(true);
            setResetResult(null);
          }}
          className="px-4 py-2 bg-red-600 text-white rounded hover:bg-red-700"
        >
          開催を終了する（データを削除）
        </button>
      ) : (
        <div className="border border-red-300 bg-red-50 rounded p-4 space-y-3">
          <p className="text-sm text-red-800">
            このテーマの対話・参加者・抽出した意見・レポートを削除します。元に戻せません。
          </p>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={saveBeforeReset}
              onChange={(e) => setSaveBeforeReset(e.target.checked)}
            />
            削除の前にログ（ZIP）をダウンロードする
          </label>
          <label className="block text-sm">
            確認のため、テーマ名「{themeTitle}」を入力してください
            <input
              type="text"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              className="mt-1 block w-full border rounded px-2 py-1"
            />
          </label>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={endSession}
              disabled={confirmText !== themeTitle || resetting || downloading}
              className="px-4 py-2 bg-red-600 text-white rounded hover:bg-red-700 disabled:opacity-50"
            >
              {downloading
                ? "ログを保存中…"
                : resetting
                  ? "削除中…"
                  : "終了してリセット"}
            </button>
            <button
              type="button"
              onClick={() => setConfirmOpen(false)}
              className="px-4 py-2 border rounded"
            >
              キャンセル
            </button>
          </div>
        </div>
      )}

      {resetResult && (
        <div className="mt-4 bg-green-50 border border-green-300 rounded p-3 text-sm">
          開催を終了しました（{formatTime(resetResult.at)}）。削除:{" "}
          {Object.entries(resetResult.deleted)
            .filter(([, n]) => n > 0)
            .map(([k, n]) => `${DELETED_LABELS[k] ?? k} ${n}件`)
            .join("、") || "なし"}
        </div>
      )}
    </div>
  );
};

const Stat: FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="border rounded p-2">
    <div className="text-gray-500 text-xs">{label}</div>
    <div className="font-medium break-all">{value}</div>
  </div>
);

export default VrcSessionPanel;
