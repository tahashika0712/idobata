import { Check, Pencil } from "lucide-react";
import type React from "react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { apiClient } from "../../services/api/apiClient";
import { userIdManager } from "../../utils/userIdManager";
import {
  VRC_NAME_MAX_LENGTH,
  vrcNameManager,
} from "../../utils/vrcNameManager";

function useVrcName(): string | null {
  return useSyncExternalStore(
    (cb) => vrcNameManager.subscribe(cb),
    () => vrcNameManager.getVrcName(),
    () => null
  );
}

/**
 * 「VRC連携中: {vrcName}」バッジ。鉛筆ボタンで表示名を手動修正できる。
 * VRC から来ていない（vrcName が無い）場合は何も表示しない。
 */
const VrcBadge: React.FC = () => {
  const vrcName = useVrcName();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  // いどばた側のプロフィール表示名にも VRC 名を反映する（1回だけ）
  useEffect(() => {
    if (!vrcName) return;
    const userId = userIdManager.getUserId();
    if (vrcNameManager.isSyncedFor(userId)) return;
    apiClient.updateUserDisplayName(userId, vrcName).then((result) => {
      if (result.isOk()) vrcNameManager.markSyncedFor(userId);
    });
  }, [vrcName]);

  if (!vrcName) return null;

  if (editing) {
    return (
      <form
        className="flex items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.trim()) vrcNameManager.setVrcName(draft);
          setEditing(false);
        }}
      >
        <input
          aria-label="VRChat表示名"
          className="w-32 rounded border border-[#94B9F9] px-2 py-0.5 text-xs text-[#27272A]"
          value={draft}
          maxLength={VRC_NAME_MAX_LENGTH}
          onChange={(e) => setDraft(e.target.value)}
          // biome-ignore lint/a11y/noAutofocus: 編集開始直後に入力できるようにする
          autoFocus
        />
        <button
          type="submit"
          aria-label="保存"
          className="rounded p-1 text-[#2D80FF] hover:bg-[#E6F0FF]"
        >
          <Check className="h-3.5 w-3.5" />
        </button>
      </form>
    );
  }

  return (
    <div
      className="flex items-center gap-1 rounded-full bg-[#E6F0FF] px-2.5 py-0.5 text-xs font-bold text-[#2D80FF]"
      title="VRChatワールドの意見空間にこの名前で表示されます"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
      <span className="max-w-[10rem] truncate">VRC連携中: {vrcName}</span>
      <button
        type="button"
        aria-label="VRChat表示名を修正"
        className="rounded p-0.5 hover:bg-white"
        onClick={() => {
          setDraft(vrcName);
          setEditing(true);
        }}
      >
        <Pencil className="h-3 w-3" />
      </button>
    </div>
  );
};

export default VrcBadge;
