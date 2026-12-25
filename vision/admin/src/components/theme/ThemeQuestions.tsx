// [tahashika] テーマ編集画面の「重要論点」：作り直し・表示の切り替え・レポート作成（上流の表を置き換え）
import React, { useCallback, useEffect, useState } from "react";
import type { FC } from "react";
import { apiClient } from "../../services/api/apiClient";
import type {
  AdminQuestion,
  AdminQuestionList,
  ReportType,
} from "../../services/api/types";
import { Button } from "../ui/button";

const REPORTS: { type: ReportType; label: string }[] = [
  { type: "visual", label: "イラスト要約" },
  { type: "debate", label: "意見の共通点と違い" },
  { type: "report", label: "意見まとめ" },
];
const POLL_MS = 3000;

const formatDate = (value: string) =>
  new Date(value).toLocaleString("ja-JP", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

const isBusy = (list: AdminQuestionList | null) =>
  Boolean(
    list?.generating ||
      list?.questions.some(
        (q) => q.linking || REPORTS.some((r) => q.reports[r.type].running)
      )
  );

const ThemeQuestions: FC<{ themeId: string }> = ({ themeId }) => {
  const [list, setList] = useState<AdminQuestionList | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(
    null
  );
  const [isGenerating, setIsGenerating] = useState(false);
  const [pending, setPending] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await apiClient.getAdminQuestions(themeId);
    result.match(
      (value) => {
        setList(value);
        setLoadError(null);
      },
      () => setLoadError("論点を読み込めませんでした。")
    );
  }, [themeId]);

  useEffect(() => {
    load();
  }, [load]);

  // 論点づくり・紐付け・レポート作成のどれかが動いている間だけ、状態を取り直す
  const busy = isGenerating || isBusy(list);
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, [busy, load]);

  const shown = list?.questions.filter((q) => !q.hiddenAt) ?? [];
  const hidden = list?.questions.filter((q) => q.hiddenAt) ?? [];
  const generating = isGenerating || Boolean(list?.generating);

  const generate = async () => {
    if (
      shown.length > 0 &&
      !window.confirm(
        `今の論点 ${shown.length} 個を、新しい論点と入れ替えます。\n\n・今の論点は「以前の論点」に移り、いつでも戻せます\n・新しい論点のレポートは、あらためて作る必要があります\n\n作り直しますか？`
      )
    ) {
      return;
    }
    setIsGenerating(true);
    setMessage(null);
    const result = await apiClient.generateQuestions(themeId);
    result.match(
      ({ created, hidden: replaced }) =>
        setMessage({
          ok: true,
          text: `新しい論点を ${created} 個表示しました。${replaced > 0 ? `前の ${replaced} 個は「以前の論点」に移しました。` : ""}意見との紐付けが終わると、レポートを作れます。`,
        }),
      (error) =>
        // 応答だけ途切れた場合（504・524 など）は、裏で作成が続いていることがある
        setMessage({
          ok: false,
          text: [409, 500].includes(error.status ?? 0)
            ? error.message
            : "結果を受け取れませんでした。作成が続いていることがあるので、少し待ってから一覧を確認してください。",
        })
    );
    await load();
    setIsGenerating(false);
  };

  const run = async (
    key: string,
    action: () => ReturnType<typeof apiClient.generateQuestionReport>
  ) => {
    setPending(key);
    setMessage(null);
    const result = await action();
    if (result.isErr()) setMessage({ ok: false, text: result.error.message });
    await load();
    setPending(null);
  };

  const setHidden = async (question: AdminQuestion, value: boolean) => {
    setPending(question._id);
    setMessage(null);
    const result = await apiClient.setQuestionHidden(
      themeId,
      question._id,
      value
    );
    if (result.isErr()) setMessage({ ok: false, text: result.error.message });
    await load();
    setPending(null);
  };

  return (
    <section className="mt-8">
      <h2 className="text-xl font-semibold mb-4">論点</h2>

      <div className="mb-4 p-4 bg-background rounded-lg border border-border shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          集まった課題から、論点を 6 個ほど作ります。
          {shown.length > 0 && "作り直すと、今の論点と入れ替わります。"}
        </p>
        <Button type="button" onClick={generate} disabled={!list || generating}>
          {generating ? "作成中…" : shown.length > 0 ? "作り直す" : "作成する"}
        </Button>
      </div>

      <div aria-live="polite">
        {generating && shown.length > 0 && (
          <p className="mb-4 text-sm text-muted-foreground">
            新しい論点がそろうまで、参加者には今の論点が表示されます。
          </p>
        )}
        {message && (
          <p
            className={`mb-4 p-3 rounded-lg border text-sm text-foreground ${message.ok ? "bg-success/20 border-success/40" : "bg-destructive/10 border-destructive/40"}`}
          >
            {message.text}
          </p>
        )}
        {loadError && (
          <p className="mb-4 p-3 rounded-lg border text-sm bg-destructive/10 border-destructive/40">
            {loadError}
            <Button type="button" variant="link" size="sm" onClick={load}>
              もう一度読み込む
            </Button>
          </p>
        )}
      </div>

      {!list && !loadError && (
        <p className="text-sm text-muted-foreground">読み込み中…</p>
      )}
      {list && shown.length === 0 && (
        <p className="p-6 text-center text-sm text-muted-foreground border border-dashed border-border rounded-lg">
          表示中の論点はありません
        </p>
      )}

      <ul className="space-y-3">
        {shown.map((q) => (
          <li
            key={q._id}
            className="p-4 bg-background rounded-lg border border-border shadow-sm"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-semibold">{q.tagLine || q.questionText}</h3>
                {q.tagLine && <p className="mt-1 text-sm">{q.questionText}</p>}
                <p className="mt-1 text-xs text-muted-foreground">
                  {formatDate(q.createdAt)} 作成・紐付いた意見 {q.opinions} 件
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pending !== null || generating}
                onClick={() => setHidden(q, true)}
              >
                非表示にする
              </Button>
            </div>

            {q.linking && (
              <p className="mt-3 text-sm text-orange-800">
                意見と紐付け中です
                {q.linking.total !== null &&
                  `（${q.linking.done} / ${q.linking.total} 件）`}
                。終わるとレポートを作れます。
              </p>
            )}

            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {REPORTS.map(({ type, label }) => {
                const report = q.reports[type];
                const key = `${type}:${q._id}`;
                return (
                  <div
                    key={type}
                    className="flex sm:flex-col items-center sm:items-start justify-between gap-2 border-t border-border pt-3"
                  >
                    <div className="text-sm">
                      <p className="font-medium">{label}</p>
                      <p className="text-xs text-muted-foreground">
                        {report.createdAt
                          ? `${formatDate(report.createdAt)} 作成`
                          : "未作成"}
                      </p>
                      {report.newItems > 0 && !report.running && (
                        <p className="text-xs text-orange-800">
                          新しい意見が {report.newItems} 件あります
                        </p>
                      )}
                      {report.failed && (
                        <p className="text-xs text-red-700">
                          前回の作成に失敗しました
                        </p>
                      )}
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant={report.createdAt ? "outline" : "default"}
                      disabled={
                        Boolean(q.linking) || report.running || pending !== null
                      }
                      onClick={() =>
                        run(key, () =>
                          apiClient.generateQuestionReport(themeId, q._id, type)
                        )
                      }
                    >
                      {report.running || pending === key
                        ? "作成中…"
                        : q.linking
                          ? "紐付け待ち"
                          : report.createdAt
                            ? "更新する"
                            : "作成する"}
                    </Button>
                  </div>
                );
              })}
            </div>
          </li>
        ))}
      </ul>

      {hidden.length > 0 && (
        <details className="mt-6 rounded-lg border border-border bg-background p-4">
          <summary className="cursor-pointer font-medium">
            以前の論点（{hidden.length}）
          </summary>
          <p className="mt-2 text-sm text-muted-foreground">
            参加者には見えず、AI の対話でも使いません。レポートは残っています。
          </p>
          <ul className="mt-2 divide-y divide-border">
            {hidden.map((q) => (
              <li
                key={q._id}
                className="py-3 flex items-start justify-between gap-3"
              >
                <div className="min-w-0 text-sm">
                  <p className="font-medium">{q.tagLine || q.questionText}</p>
                  {q.tagLine && <p>{q.questionText}</p>}
                  <p className="text-xs text-muted-foreground">
                    {formatDate(q.createdAt)} 作成・紐付いた意見 {q.opinions} 件
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={pending !== null || generating}
                  onClick={() => setHidden(q, false)}
                >
                  再表示
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
};

export default ThemeQuestions;
