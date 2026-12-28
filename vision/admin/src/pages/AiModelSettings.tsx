// [tahashika] 管理画面「AI モデル設定」（上流には無い追加）
// 用途ごとに使う AI モデルと「思考の量」を選ぶ。保存すると 30 秒以内に全体へ反映される（再起動不要）。
import { useEffect, useMemo, useState } from "react";
import type { FC } from "react";
import { Button } from "../components/ui/button";
import {
  type CatalogModel,
  REASONING_LABELS,
  adminFetch,
  fetchModelCatalog,
  formatPrice,
  modelLabel,
} from "../services/tahashika/adminApi";

type Role = "chat" | "extraction" | "linking" | "pro" | "visual";
interface RoleSetting {
  model: string;
  reasoning: string;
}
type Settings = Record<Role, RoleSetting>;
interface SettingsResponse {
  settings: Settings;
  envDefaults: Record<Role, string>;
  reasoningOptions: string[];
  updatedAt: string | null;
}
interface TestResult {
  ok: boolean;
  seconds?: number;
  reply?: string;
  cost?: number | null;
  outputTokens?: number | null;
  reasoningTokens?: number | null;
  provider?: string | null;
  message?: string;
}

const ROLES: {
  key: Role;
  title: string;
  description: string;
  recommended: string;
  recommendedDirect: string; // Google に直接つなぐとき（2026-12-28 に見比べて、質が落ちないものだけ Gemini）
}[] = [
  {
    key: "chat",
    title: "チャットの返答",
    description:
      "参加者と AI のチャットで、AI が返事をするときに使います（テーマ編集画面のテストチャットも同じ）。参加者が待つ時間に直結するので、速さを重視するのがおすすめです。",
    recommended: "google/gemini-3.8-flash",
    recommendedDirect: "anthropic/claude-haiku-5.5",
  },
  {
    key: "extraction",
    title: "意見の抽出",
    description:
      "チャットの裏側で、会話を読んで「課題」「解決策」を文章にまとめて取り出すときに使います。参加者は待たされませんが、意見の質に直結するので、質を重視するのがおすすめです。",
    recommended: "google/gemini-3.8-flash",
    recommendedDirect: "google/gemini-3.8-flash",
  },
  {
    key: "linking",
    title: "意見と論点の紐付け",
    description:
      "取り出した意見 1 件ごとに、各論点と関係があるかを判定します（意見数 × 論点数の回数だけ呼ばれるので、AI の費用の大半を占めます）。判定だけなので安いモデルで十分です。関連度 0.5 未満の判定は保存しません。",
    recommended: "anthropic/claude-haiku-5.5",
    recommendedDirect: "google/gemini-3.5-flash-lite",
  },
  {
    key: "pro",
    title: "論点・レポート・分析",
    description:
      "論点の生成、意見まとめ、ダイジェスト、政策案、意見の共通点と違いに使います。管理者がボタンを押したときにまとめて動く処理なので、質を重視するのがおすすめです。",
    recommended: "anthropic/claude-sonnet-5.5",
    recommendedDirect: "anthropic/claude-sonnet-5.5",
  },
  {
    key: "visual",
    title: "イラスト要約",
    description:
      "論点ごとのイラスト要約（HTML のグラフィック）を作るときに使います。",
    recommended: "anthropic/claude-sonnet-5.5",
    recommendedDirect: "google/gemini-3.8-flash",
  },
];

const emptySettings: Settings = {
  chat: { model: "", reasoning: "" },
  extraction: { model: "", reasoning: "" },
  linking: { model: "", reasoning: "" },
  pro: { model: "", reasoning: "" },
  visual: { model: "", reasoning: "" },
};

const AiModelSettings: FC = () => {
  const [saved, setSaved] = useState<SettingsResponse | null>(null);
  const [draft, setDraft] = useState<Settings>(emptySettings);
  const [catalog, setCatalog] = useState<CatalogModel[]>([]);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(
    null
  );
  const [tests, setTests] = useState<
    Partial<Record<Role, TestResult | "running">>
  >({});

  useEffect(() => {
    adminFetch<SettingsResponse>("/api/admin/ai-models")
      .then((r) => {
        setSaved(r);
        setDraft(r.settings);
      })
      .catch((e) => setMessage({ ok: false, text: e.message }))
      .finally(() => setLoading(false));
    fetchModelCatalog()
      .then(setCatalog)
      .catch((e) => setCatalogError(e.message));
  }, []);

  const byId = useMemo(() => new Map(catalog.map((m) => [m.id, m])), [catalog]);

  const direct = catalog.some((m) => m.direct);

  const effectiveModel = (role: Role, s: Settings) =>
    s[role].model || saved?.envDefaults[role] || "";

  const dirty =
    saved !== null && JSON.stringify(saved.settings) !== JSON.stringify(draft);

  const setRole = (role: Role, patch: Partial<RoleSetting>) => {
    setDraft((d) => ({ ...d, [role]: { ...d[role], ...patch } }));
    setTests((t) => ({ ...t, [role]: undefined }));
    setMessage(null);
  };

  const save = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const r = await adminFetch<SettingsResponse>("/api/admin/ai-models", {
        method: "PUT",
        body: draft,
      });
      setSaved(r);
      setDraft(r.settings);
      setMessage({
        ok: true,
        text: "保存しました。30 秒以内にサイト全体へ反映されます（再起動は不要です）。",
      });
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const runTest = async (role: Role) => {
    setTests((t) => ({ ...t, [role]: "running" }));
    try {
      const r = await adminFetch<TestResult>("/api/admin/ai-models/test", {
        method: "POST",
        body: {
          model: effectiveModel(role, draft),
          reasoning: draft[role].reasoning,
        },
      });
      setTests((t) => ({ ...t, [role]: r }));
    } catch (e) {
      setTests((t) => ({
        ...t,
        [role]: { ok: false, message: (e as Error).message },
      }));
    }
  };

  if (loading) return <div className="p-4">読み込み中...</div>;

  return (
    <div className="max-w-4xl">
      <h1 className="text-2xl font-bold mb-2">AI モデル設定</h1>
      <p className="text-sm text-muted-foreground mb-1">
        用途ごとに、使う AI
        モデルと「思考の量」を選べます。保存すると再起動なしで反映されます。
      </p>
      <p className="text-sm text-muted-foreground mb-6">
        「思考の量」を少なめにすると返答が速く安くなります。うまく動くかは、保存前に「接続テスト」で確かめてください。
      </p>

      {catalogError && (
        <div className="mb-4 bg-amber-100 text-amber-800 p-2 rounded text-sm">
          モデルの一覧を取得できませんでした（{catalogError}）。
        </div>
      )}

      {ROLES.map((role) => {
        const s = draft[role.key];
        const model = effectiveModel(role.key, draft);
        const info = byId.get(model);
        const test = tests[role.key];
        const envInfo = byId.get(saved?.envDefaults[role.key] || "");
        return (
          <section
            key={role.key}
            className="mb-6 p-4 border border-border rounded-lg bg-background"
          >
            <h2 className="text-lg font-bold">{role.title}</h2>
            <p className="text-sm text-muted-foreground mb-3">
              {role.description}
            </p>

            <label
              htmlFor={`model-${role.key}`}
              className="block text-sm font-medium mb-1"
            >
              モデル
            </label>
            <select
              id={`model-${role.key}`}
              value={s.model}
              onChange={(e) => setRole(role.key, { model: e.target.value })}
              className="w-full max-w-xl px-3 py-2 border border-input rounded text-sm"
            >
              <option value="">
                サーバー設定（.env）のまま：
                {envInfo ? modelLabel(envInfo) : saved?.envDefaults[role.key]}
              </option>
              {catalog.map((m) => (
                <option
                  key={m.id}
                  value={m.id}
                  disabled={m.available === false}
                >
                  {modelLabel(m)}
                  {m.id === (direct ? role.recommendedDirect : role.recommended)
                    ? " ★おすすめ"
                    : ""}
                  {m.available === false ? "（現在提供停止中）" : ""}
                </option>
              ))}
              {s.model !== "" && !info && catalog.length > 0 && (
                <option value={s.model}>{s.model}（一覧外）</option>
              )}
            </select>

            {info ? (
              <div className="text-xs mt-2">
                <span>{info.note}</span>
                <span className="text-muted-foreground ml-2">
                  {formatPrice(info)}
                </span>
                {info.direct && (
                  <span className="block mt-1 text-green-700">
                    Google に直接つなぎます（Google Cloud のクレジットの対象）
                  </span>
                )}
              </div>
            ) : (
              <div className="text-xs mt-2 text-muted-foreground">
                使用されるモデル: {model}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 mt-3">
              <label htmlFor={`reasoning-${role.key}`} className="text-sm">
                思考の量
              </label>
              <select
                id={`reasoning-${role.key}`}
                value={s.reasoning}
                onChange={(e) =>
                  setRole(role.key, { reasoning: e.target.value })
                }
                className="border border-input rounded px-2 py-1 text-sm"
              >
                {Object.entries(REASONING_LABELS).map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
              {info && !info.reasoning && s.reasoning !== "" && (
                <span className="text-xs text-amber-600">
                  このモデルは思考の量の指定に対応していない可能性があります
                </span>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => runTest(role.key)}
                disabled={test === "running" || !model}
              >
                {test === "running" ? "テスト中..." : "接続テスト"}
              </Button>
            </div>

            {test && test !== "running" && (
              <div
                className={`mt-2 p-2 rounded text-sm ${
                  test.ok
                    ? "bg-green-50 text-green-900"
                    : "bg-red-100 text-red-700"
                }`}
              >
                {test.ok ? (
                  <>
                    <div className="font-medium">
                      成功
                      {test.provider === "google-direct"
                        ? "（Google に直接接続）"
                        : info?.direct
                          ? "（Google に直接つながらず、OpenRouter を使用）"
                          : ""}
                      ：{test.seconds?.toFixed(1)} 秒
                      {test.cost != null &&
                        ` / 約 ${(test.cost * 150).toFixed(2)} 円`}
                      {test.reasoningTokens != null &&
                        test.outputTokens != null &&
                        `（出力 ${test.outputTokens} トークン、うち思考 ${test.reasoningTokens}）`}
                    </div>
                    <div className="text-xs mt-1 whitespace-pre-wrap">
                      試しの返答: {test.reply}
                    </div>
                  </>
                ) : (
                  test.message
                )}
              </div>
            )}
          </section>
        );
      })}

      <div className="sticky z-10 -bottom-4 md:-bottom-6 bg-background py-3 border-t flex flex-wrap items-center gap-3">
        <Button type="button" onClick={save} disabled={!dirty || saving}>
          {saving ? "保存中..." : "保存する"}
        </Button>
        {dirty && (
          <Button
            type="button"
            variant="ghost"
            onClick={() => saved && setDraft(saved.settings)}
          >
            変更を取り消す
          </Button>
        )}
        {dirty && (
          <span className="text-sm text-amber-600">未保存の変更があります</span>
        )}
        {message && (
          <span
            className={`text-sm ${message.ok ? "text-green-700" : "text-red-600"}`}
          >
            {message.text}
          </span>
        )}
      </div>

      <p className="text-xs text-muted-foreground mt-4">
        ※ 意見の類似検索に使う「埋め込み」（OpenAI
        text-embedding-3-small）はここでは変更できません。 ※ 円換算は 1 ドル =
        150 円の目安です。
      </p>
    </div>
  );
};

export default AiModelSettings;
