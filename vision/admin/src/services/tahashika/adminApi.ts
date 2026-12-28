// [tahashika] 追加機能（テストチャット・AI モデル設定）用の小さな API ヘルパー（上流には無い追加）
const API_BASE = import.meta.env.VITE_API_BASE_URL || "";

export async function adminFetch<T>(
  path: string,
  init: { method?: string; body?: unknown } = {}
): Promise<T> {
  const token = localStorage.getItem("auth_token");
  const res = await fetch(`${API_BASE}${path}`, {
    method: init.method || "GET",
    headers: {
      ...(init.body !== undefined
        ? { "Content-Type": "application/json" }
        : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      (data as { message?: string }).message || `エラー (${res.status})`
    );
  }
  return data as T;
}

/** 管理画面で選べるモデル（サーバー側で主要 5 種類に絞ってある） */
export interface CatalogModel {
  id: string;
  label: string;
  vendor: string;
  note: string;
  available: boolean | null; // OpenRouter で提供中か（一覧が取れなければ null）
  inputPrice: number | null; // USD / 100 万トークン
  outputPrice: number | null;
  reasoning: boolean;
  direct: boolean; // Google に直接つなぐ（クレジットの対象）
}

let catalogPromise: Promise<CatalogModel[]> | null = null;
/** 選べるモデルの一覧（画面を開いている間は 1 回だけ取得） */
export function fetchModelCatalog(): Promise<CatalogModel[]> {
  if (!catalogPromise) {
    catalogPromise = adminFetch<{ models: CatalogModel[] }>(
      "/api/admin/ai-models/catalog"
    )
      .then((r) => r.models)
      .catch((e) => {
        catalogPromise = null;
        throw e;
      });
  }
  return catalogPromise;
}

export const REASONING_LABELS: Record<string, string> = {
  "": "モデル任せ（既定）",
  low: "少なめ（速い）",
  medium: "普通",
  high: "多め（遅いが丁寧）",
};

export function formatPrice(m?: CatalogModel): string {
  if (!m || m.inputPrice === null || m.outputPrice === null) return "";
  const f = (n: number) => (n < 1 ? n.toFixed(2) : n.toFixed(1));
  return `料金：入力 $${f(m.inputPrice)} / 出力 $${f(m.outputPrice)}（100万トークンあたり）`;
}

/** プルダウンに出す名前 */
export function modelLabel(m: CatalogModel): string {
  return `${m.label}（${m.vendor}）`;
}
