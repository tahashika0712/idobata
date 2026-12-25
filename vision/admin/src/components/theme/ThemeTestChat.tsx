// [tahashika] テーマの AI プロンプトを試す「テストチャット」と「自動対話テスト」（上流には無い追加）
// どちらもデータベースには保存しない。画面を閉じると会話は消える。
import { useEffect, useRef, useState } from "react";
import type { FC } from "react";
import { apiClient } from "../../services/api/apiClient";
import {
  type CatalogModel,
  REASONING_LABELS,
  adminFetch,
  fetchModelCatalog,
  formatPrice,
  modelLabel,
} from "../../services/tahashika/adminApi";
import { Button } from "../ui/button";

type Role = "user" | "assistant";
interface Msg {
  role: Role;
  content: string;
  meta?: string; // ボット返答の所要時間とモデル
}
type PromptSource = "override" | "theme" | "default";

const API_BASE = "/api/admin/test-chat";

function post<T>(path: string, body: unknown): Promise<T> {
  return adminFetch<T>(`${API_BASE}${path}`, { method: "POST", body });
}

function getDefaults(): Promise<{
  defaultChatPrompt: string;
  defaultPersonaPrompt: string;
}> {
  return adminFetch(`${API_BASE}/defaults`);
}

const SOURCE_LABEL: Record<PromptSource, string> = {
  override: "この欄のプロンプト",
  theme: "テーマに保存済みのプロンプト",
  default: "システム既定のプロンプト",
};

interface Props {
  themeId: string;
  themeTitle?: string;
  savedPrompt?: string;
  /** テスト欄のプロンプトをテーマに保存したあとに呼ばれる */
  onPromptSaved?: (prompt: string) => void;
}

const ThemeTestChat: FC<Props> = ({
  themeId,
  themeTitle = "",
  savedPrompt = "",
  onPromptSaved,
}) => {
  const [prompt, setPrompt] = useState(savedPrompt);
  const [defaults, setDefaults] = useState<{
    defaultChatPrompt: string;
    defaultPersonaPrompt: string;
  } | null>(null);
  const [mode, setMode] = useState<"manual" | "auto">("manual");
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSource, setLastSource] = useState<PromptSource | null>(null);
  const [turns, setTurns] = useState(5);
  const [persona, setPersona] = useState("");
  const [showPersona, setShowPersona] = useState(false);
  // その場だけ使うモデル（空 = 「AI モデル設定」のチャット用モデル）
  const [testModel, setTestModel] = useState("");
  const [testReasoning, setTestReasoning] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<CatalogModel[]>([]);
  const stopRef = useRef(false);
  // 会話のリセットで進行中の応答を捨てるための番号
  const runIdRef = useRef(0);
  // 「本体に取り込む」の確認ダイアログ
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPrompt(savedPrompt);
  }, [savedPrompt]);

  useEffect(() => {
    getDefaults()
      .then((d) => {
        setDefaults(d);
        setPersona((p) => p || d.defaultPersonaPrompt);
      })
      .catch((e) => setError(e.message));
    fetchModelCatalog()
      .then(setCatalog)
      .catch(() => {});
  }, []);

  const modelBody = () => ({
    model: testModel.trim(),
    ...(testReasoning !== null ? { reasoning: testReasoning } : {}),
  });

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages]);

  const toApi = (history: Msg[]) =>
    history.map(({ role, content }) => ({ role, content }));

  const botReply = async (history: Msg[]): Promise<Msg> => {
    const r = await post<{
      reply: string;
      promptSource: PromptSource;
      seconds: number;
      model: string;
    }>("/reply", {
      themeId,
      prompt,
      messages: toApi(history),
      ...modelBody(),
    });
    setLastSource(r.promptSource);
    return {
      role: "assistant",
      content: r.reply,
      meta: `${r.seconds.toFixed(1)} 秒 / ${r.model}`,
    };
  };

  const sendManual = async () => {
    const text = input.trim();
    if (!text || busy) return;
    setError(null);
    const runId = runIdRef.current;
    const history: Msg[] = [...messages, { role: "user", content: text }];
    setMessages(history);
    setInput("");
    setBusy(true);
    try {
      const reply = await botReply(history);
      if (runIdRef.current !== runId) return; // リセット済み
      setMessages([...history, reply]);
    } catch (e) {
      if (runIdRef.current === runId) setError((e as Error).message);
    } finally {
      if (runIdRef.current === runId) setBusy(false);
    }
  };

  const runAuto = async () => {
    if (busy) return;
    setError(null);
    stopRef.current = false;
    const runId = runIdRef.current;
    setBusy(true);
    let history: Msg[] = [];
    setMessages([]);
    try {
      for (let i = 0; i < turns; i++) {
        if (stopRef.current) break;
        const p = await post<{ reply: string }>("/persona", {
          themeId,
          persona,
          messages: toApi(history),
          ...modelBody(),
        });
        if (runIdRef.current !== runId) return; // リセット済み
        history = [...history, { role: "user", content: p.reply }];
        setMessages(history);
        if (stopRef.current) break;
        const reply = await botReply(history);
        if (runIdRef.current !== runId) return;
        history = [...history, reply];
        setMessages(history);
      }
    } catch (e) {
      if (runIdRef.current === runId) setError((e as Error).message);
    } finally {
      if (runIdRef.current === runId) setBusy(false);
    }
  };

  // 会話をリセット（進行中の応答や自動対話も止めて、結果は捨てる）
  const reset = () => {
    stopRef.current = true;
    runIdRef.current += 1;
    setBusy(false);
    setMessages([]);
    setInput("");
    setError(null);
    setLastSource(null);
  };

  // テスト欄のプロンプトをテーマ本体に保存する（確認ダイアログで「上書き保存する」を押したときだけ）
  const savePromptToTheme = async () => {
    setSaving(true);
    setSaveMessage(null);
    const newPrompt = prompt;
    const result = await apiClient.updateTheme(themeId, {
      customPrompt: newPrompt,
    });
    result.match(
      () => {
        setSaveMessage({
          ok: true,
          text: "テーマの AI プロンプトに保存しました。参加者のチャットには次のメッセージから反映されます。",
        });
        onPromptSaved?.(newPrompt);
      },
      (error) => {
        setSaveMessage({
          ok: false,
          text: `保存に失敗しました: ${error.message}`,
        });
      }
    );
    setSaving(false);
    setConfirmOpen(false);
  };

  const canImport = prompt.trim() !== "" && prompt !== savedPrompt;

  const effectiveSource: PromptSource =
    prompt.trim() !== "" ? "override" : savedPrompt ? "theme" : "default";

  return (
    <div className="mt-8 border-t pt-6">
      <h2 className="text-xl font-bold mb-1">AI プロンプトのテスト</h2>
      <p className="text-sm text-muted-foreground mb-4">
        参加者と同じ条件（プロンプト＋論点の参考情報）で AI と会話できます。
        会話はどこにも保存されず、意見の抽出も行われません。AI
        の利用料は通常どおりかかります。
      </p>

      <label htmlFor="test-prompt" className="block font-medium mb-1">
        テストに使うプロンプト（ここで書き換えても保存されません）
      </label>
      <textarea
        id="test-prompt"
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        rows={8}
        placeholder="空欄の場合は、テーマに保存済みのプロンプト（それも空ならシステム既定のプロンプト）で応答します"
        className="w-full px-3 py-2 border border-input rounded text-sm focus:outline-none focus:ring-2 focus:ring-ring"
      />
      <div className="flex flex-wrap gap-2 mt-2 mb-1 text-sm">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setPrompt(savedPrompt)}
        >
          保存済みの内容に戻す
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!defaults}
          onClick={() => defaults && setPrompt(defaults.defaultChatPrompt)}
        >
          既定プロンプトを入れる
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={!canImport || saving}
          onClick={() => {
            setSaveMessage(null);
            setConfirmOpen(true);
          }}
          title={
            canImport
              ? "この欄の内容をテーマの AI プロンプトとして保存します（確認あり）"
              : "保存済みの内容と同じか、空欄です"
          }
        >
          このプロンプトを本体に取り込む
        </Button>
      </div>
      {saveMessage && (
        <div
          className={`mb-2 p-2 rounded text-sm ${
            saveMessage.ok
              ? "bg-green-50 text-green-900"
              : "bg-red-100 text-red-700"
          }`}
        >
          {saveMessage.text}
        </div>
      )}
      <p className="text-xs text-muted-foreground mb-4">
        使用されるプロンプト: {SOURCE_LABEL[effectiveSource]}
        {effectiveSource === "override" && prompt !== savedPrompt && (
          <span className="ml-2 text-amber-600">
            （保存済みの内容と異なります。気に入ったら「このプロンプトを本体に取り込む」で保存できます）
          </span>
        )}
      </p>

      <div className="mb-4 p-3 border border-border rounded text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="test-model">このテストで使うモデル</label>
          <select
            id="test-model"
            value={testModel}
            onChange={(e) => setTestModel(e.target.value)}
            disabled={busy}
            className="flex-1 min-w-[16rem] px-2 py-1 border border-input rounded"
          >
            <option value="">「AI モデル設定」のチャット用モデル</option>
            {catalog.map((m) => (
              <option key={m.id} value={m.id} disabled={m.available === false}>
                {modelLabel(m)}
              </option>
            ))}
          </select>
          <label htmlFor="test-reasoning">思考の量</label>
          <select
            id="test-reasoning"
            value={testReasoning ?? "__setting"}
            onChange={(e) =>
              setTestReasoning(
                e.target.value === "__setting" ? null : e.target.value
              )
            }
            disabled={busy}
            className="border border-input rounded px-2 py-1"
          >
            <option value="__setting">設定どおり</option>
            {Object.entries(REASONING_LABELS).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <p className="text-xs text-muted-foreground mt-1">
          ここでの選択は保存されず、参加者のチャットには影響しません（速さの比べ方を試す用）。
          本番で使うモデルは、メニューの「AI モデル設定」で変更します。
          {testModel.trim() &&
            catalog.find((m) => m.id === testModel.trim()) &&
            ` ${formatPrice(catalog.find((m) => m.id === testModel.trim()))}`}
        </p>
      </div>

      <div className="flex flex-wrap gap-2 mb-3">
        <Button
          type="button"
          variant={mode === "manual" ? "default" : "outline"}
          onClick={() => setMode("manual")}
          disabled={busy}
        >
          手動でチャット
        </Button>
        <Button
          type="button"
          variant={mode === "auto" ? "default" : "outline"}
          onClick={() => setMode("auto")}
          disabled={busy}
        >
          自動対話テスト
        </Button>
        <Button
          type="button"
          variant="outline"
          className="ml-auto"
          onClick={reset}
          disabled={messages.length === 0 && !busy && !error}
        >
          会話をリセット
        </Button>
      </div>

      {mode === "auto" && (
        <div className="mb-3 p-3 border border-border rounded bg-muted/30 text-sm">
          <p className="mb-2">
            「テーマに詳しくない一般の参加者」役の AI
            が、テーマのタイトルと説明だけを見て話しかけ、
            ボットと自動で会話します。
          </p>
          <div className="flex items-center gap-3 flex-wrap">
            <label htmlFor="turns">往復数</label>
            <select
              id="turns"
              value={turns}
              onChange={(e) => setTurns(Number(e.target.value))}
              disabled={busy}
              className="border border-input rounded px-2 py-1"
            >
              {[3, 5, 8, 10].map((n) => (
                <option key={n} value={n}>
                  {n} 往復
                </option>
              ))}
            </select>
            {!busy ? (
              <Button type="button" onClick={runAuto} disabled={!defaults}>
                自動対話を開始
              </Button>
            ) : (
              <Button
                type="button"
                variant="destructive"
                onClick={() => {
                  stopRef.current = true;
                }}
              >
                停止
              </Button>
            )}
            <button
              type="button"
              className="text-primary underline"
              onClick={() => setShowPersona((v) => !v)}
            >
              参加者役のプロンプトを{showPersona ? "隠す" : "見る・編集する"}
            </button>
          </div>
          {showPersona && (
            <div className="mt-2">
              <textarea
                value={persona}
                onChange={(e) => setPersona(e.target.value)}
                rows={10}
                disabled={busy}
                className="w-full px-3 py-2 border border-input rounded text-sm"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy || !defaults}
                onClick={() =>
                  defaults && setPersona(defaults.defaultPersonaPrompt)
                }
              >
                参加者役を既定に戻す
              </Button>
            </div>
          )}
        </div>
      )}

      <div className="border border-border rounded p-3 h-[28rem] overflow-y-auto bg-background">
        {messages.length === 0 && !busy && (
          <p className="text-sm text-muted-foreground text-center mt-8">
            {mode === "manual"
              ? "参加者になったつもりで、下の欄からメッセージを送ってください"
              : "「自動対話を開始」を押すと会話が始まります"}
          </p>
        )}
        {messages.map((m, i) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: 会話は追記のみで並び替えない
            key={i}
            className={`mb-3 flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
          >
            <div
              className={`max-w-[80%] rounded-lg px-3 py-2 text-sm whitespace-pre-wrap ${
                m.role === "user"
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-foreground"
              }`}
            >
              <div className="text-[10px] opacity-70 mb-1">
                {m.role === "user"
                  ? mode === "auto"
                    ? "参加者役 AI"
                    : "あなた（参加者として）"
                  : "ボット"}
              </div>
              {m.content}
              {m.meta && (
                <div className="text-[10px] opacity-60 mt-1">{m.meta}</div>
              )}
            </div>
          </div>
        ))}
        {busy && (
          <p className="text-xs text-muted-foreground">AI が入力中...</p>
        )}
        <div ref={bottomRef} />
      </div>

      {error && (
        <div className="mt-2 bg-red-100 text-red-700 p-2 rounded text-sm">
          {error}
        </div>
      )}

      {mode === "manual" && (
        <div className="flex gap-2 mt-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                sendManual();
              }
            }}
            rows={2}
            placeholder="メッセージ（Ctrl+Enter で送信）"
            disabled={busy}
            className="flex-1 px-3 py-2 border border-input rounded text-sm"
          />
          <Button
            type="button"
            onClick={sendManual}
            disabled={busy || !input.trim()}
          >
            送信
          </Button>
        </div>
      )}

      <div className="mt-2 text-xs text-muted-foreground">
        {lastSource &&
          `直近の応答に使ったプロンプト: ${SOURCE_LABEL[lastSource]}`}
      </div>

      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <dialog
            open
            aria-modal="true"
            aria-labelledby="import-confirm-title"
            onKeyDown={(e) => {
              if (e.key === "Escape" && !saving) setConfirmOpen(false);
            }}
            className="static m-0 p-0 border-0 bg-background text-foreground rounded-lg shadow-lg w-full max-w-4xl max-h-[90vh] flex flex-col"
          >
            <div className="p-4 border-b">
              <h3 id="import-confirm-title" className="text-lg font-bold">
                テーマの AI プロンプトを上書き保存しますか？
              </h3>
              <p className="text-sm text-muted-foreground mt-1">
                {themeTitle && <>テーマ「{themeTitle}」の </>}
                AI
                プロンプトが右側の内容に置き換わります。保存すると、参加者のチャットに次のメッセージから反映されます。
                元の内容は自動では戻せないので、必要なら左側をコピーして控えておいてください。
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-4 overflow-y-auto">
              <div>
                <div className="text-sm font-medium mb-1">
                  現在保存されている内容
                </div>
                <pre className="text-xs whitespace-pre-wrap border rounded p-2 bg-muted/40 max-h-[50vh] overflow-y-auto">
                  {savedPrompt || "（空欄：システム既定のプロンプトを使用中）"}
                </pre>
              </div>
              <div>
                <div className="text-sm font-medium mb-1">
                  新しい内容（テスト欄）
                </div>
                <pre className="text-xs whitespace-pre-wrap border rounded p-2 bg-amber-50 max-h-[50vh] overflow-y-auto">
                  {prompt}
                </pre>
              </div>
            </div>
            <div className="p-4 border-t flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                autoFocus
                disabled={saving}
                onClick={() => setConfirmOpen(false)}
              >
                キャンセル
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={saving}
                onClick={savePromptToTheme}
              >
                {saving ? "保存中..." : "上書き保存する"}
              </Button>
            </div>
          </dialog>
        </div>
      )}
    </div>
  );
};

export default ThemeTestChat;
