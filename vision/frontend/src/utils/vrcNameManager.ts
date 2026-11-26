// VRChat 連携: ワールド内パネルが生成する `?vrcName=表示名` を受け取り、ブラウザに保持する。
// ここで保持した名前はチャット送信時に vrcDisplayName としてバックエンドへ送られ、
// VRC ワールド内の3D意見空間に表示される。

const VRC_NAME_KEY = "idobataVrcName";
const VRC_NAME_SYNCED_KEY = "idobataVrcNameSynced";
export const VRC_NAME_MAX_LENGTH = 64;

type Listener = () => void;
const listeners = new Set<Listener>();

function normalize(name: string | null | undefined): string | null {
  if (!name) return null;
  const cleaned = Array.from(name)
    .filter((ch) => {
      const code = ch.codePointAt(0) ?? 0;
      return code >= 0x20 && code !== 0x7f;
    })
    .join("")
    .trim();
  if (!cleaned) return null;
  return Array.from(cleaned).slice(0, VRC_NAME_MAX_LENGTH).join("");
}

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // localStorage が使えない環境（プライベートモード等）では保持しない
  }
}

export const vrcNameManager = {
  getVrcName(): string | null {
    return normalize(safeGet(VRC_NAME_KEY));
  },

  setVrcName(name: string | null): void {
    const next = normalize(name);
    if (next === this.getVrcName()) return;
    safeSet(VRC_NAME_KEY, next);
    safeSet(VRC_NAME_SYNCED_KEY, null);
    for (const l of listeners) l();
  },

  /** URL の ?vrcName= を読み取って保存する。アプリ起動時に1回呼ぶ。 */
  initFromUrl(search: string = window.location.search): void {
    const fromUrl = normalize(new URLSearchParams(search).get("vrcName"));
    if (fromUrl) this.setVrcName(fromUrl);
  },

  /** プロフィール表示名へ反映済みかどうか（userId ごとに1回だけ同期するため） */
  isSyncedFor(userId: string): boolean {
    const name = this.getVrcName();
    return !!name && safeGet(VRC_NAME_SYNCED_KEY) === `${userId}:${name}`;
  },

  markSyncedFor(userId: string): void {
    const name = this.getVrcName();
    if (name) safeSet(VRC_NAME_SYNCED_KEY, `${userId}:${name}`);
  },

  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
