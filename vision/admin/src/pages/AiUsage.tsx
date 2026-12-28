// [tahashika] 管理画面「AI の利用と費用」（上流には無い追加）
// 参加者のボタンによるレポート更新の回数と、AI の呼び出しごとに請求された金額を見せる。
import { useEffect, useState } from "react";
import type { FC } from "react";
import { adminFetch } from "../services/tahashika/adminApi";

interface PurposeRow {
  purpose: string;
  participant: boolean;
  count: number;
  cost: number;
  unknown: number;
}
interface Run {
  id: string;
  startedAt: string;
  title: string;
  types: string[];
  state: "running" | "done" | "failed" | "stopped";
  cost: number;
}
interface UsageResponse {
  days: number;
  recordedSince: string | null;
  account: {
    used: number | null;
    limit: number | null;
    remaining: number | null;
  } | null;
  google: {
    enabled: boolean;
    paused: boolean;
    count: number;
    cost: number;
  } | null;
  participantRuns: number;
  purposes: PurposeRow[];
  daily: { day: string; runs: number; cost: number; participantCost: number }[];
  runs: Run[];
}

const YEN_PER_USD = 155;
const PERIODS = [
  { days: 1, label: "今日" },
  { days: 7, label: "7日間" },
  { days: 30, label: "30日間" },
  { days: 0, label: "全期間" },
];
// 種類は backend の services/aiUsage.js（PURPOSES）と揃えること
const PURPOSE_LABELS: Record<string, string> = {
  report: "意見まとめ",
  debate: "意見の共通点と違い",
  visual: "イラスト要約",
  chat: "チャットの返答",
  extraction: "会話から意見を取り出す",
  linking: "意見と論点の紐付け",
  questions: "論点づくり",
  digest: "ダイジェスト",
  policy: "政策案",
  test: "管理画面でのテスト",
  other: "その他",
};
const REPORT_PURPOSES = ["report", "debate", "visual"];
const STATE_LABELS: Record<Run["state"], string> = {
  running: "作成中",
  done: "完了",
  failed: "失敗",
  stopped: "途中で停止",
};

const yen = (usd: number): string => {
  const value = usd * YEN_PER_USD;
  if (value === 0) return "0円";
  if (value < 0.1) return "0.1円未満";
  return `約${value < 10 ? value.toFixed(1) : Math.round(value).toLocaleString()}円`;
};
const dateTime = (value: string): string =>
  new Date(value).toLocaleString("ja-JP", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const sum = <T,>(rows: T[], pick: (row: T) => number): number =>
  rows.reduce((total, row) => total + pick(row), 0);

const Card: FC<{ label: string; value: string; note?: string }> = ({
  label,
  value,
  note,
}) => (
  <div className="p-4 border border-border rounded-lg bg-background">
    <div className="text-sm text-muted-foreground">{label}</div>
    <div className="text-2xl font-bold mt-1">{value}</div>
    {note && <div className="text-xs text-muted-foreground mt-1">{note}</div>}
  </div>
);

const AiUsage: FC = () => {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<UsageResponse | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    setError("");
    adminFetch<UsageResponse>(`/api/admin/ai-usage?days=${days}`)
      .then((r) => current && setData(r))
      .catch((e) => current && setError(e.message));
    return () => {
      current = false;
    };
  }, [days]);

  const participantRows = data?.purposes.filter((p) => p.participant) ?? [];
  const otherRows = data?.purposes.filter((p) => !p.participant) ?? [];
  const participantCost = sum(participantRows, (p) => p.cost);
  const totalCost = participantCost + sum(otherRows, (p) => p.cost);
  const unknown = sum(data?.purposes ?? [], (p) => p.unknown);
  const purposeTable = Object.keys(PURPOSE_LABELS)
    .map((purpose) => ({
      purpose,
      participant: participantRows.find((p) => p.purpose === purpose),
      other: otherRows.find((p) => p.purpose === purpose),
    }))
    .filter((r) => r.participant || r.other);
  const cell = (row?: PurposeRow) =>
    row ? `${row.count.toLocaleString()} 回・${yen(row.cost)}` : "—";

  return (
    <div className="max-w-4xl">
      <h1 className="text-2xl font-bold mb-2">AI の利用と費用</h1>
      <p className="text-sm text-muted-foreground mb-4">
        参加者がボタンでレポートを更新した回数と、AI に実際にかかった費用です。
        {data &&
          (data.recordedSince
            ? `${dateTime(data.recordedSince)} からの記録です。`
            : "まだ記録がありません。AI が使われると、ここに出ます。")}
      </p>

      <div className="flex flex-wrap gap-2 mb-4">
        {PERIODS.map((p) => (
          <button
            key={p.days}
            type="button"
            aria-pressed={days === p.days}
            onClick={() => setDays(p.days)}
            className={`px-3 py-2 text-sm border rounded ${
              days === p.days
                ? "border-primary bg-primary/10 font-bold"
                : "border-border bg-background"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {error && <p className="mb-4 text-sm text-red-600">{error}</p>}
      {!data && !error && <p>読み込み中...</p>}
      {data && (
        <>
          <div className="grid gap-3 grid-cols-2 md:grid-cols-4 mb-6">
            <Card
              label="参加者による更新"
              value={`${data.participantRuns.toLocaleString()} 回`}
              note="1回で論点1つを更新"
            />
            <Card
              label="参加者による更新の費用"
              value={yen(participantCost)}
              note={
                data.participantRuns > 0
                  ? `1回あたり ${yen(participantCost / data.participantRuns)}`
                  : undefined
              }
            />
            <Card
              label="AI の費用の合計"
              value={yen(totalCost)}
              note={`$${totalCost.toFixed(3)}`}
            />
            {data.account?.remaining != null ? (
              <Card
                label="OpenRouter の残り"
                value={yen(data.account.remaining)}
                note={`$${data.account.remaining.toFixed(2)}。${
                  data.google?.enabled
                    ? "Google に直接つなげないときにも使います"
                    : "なくなるとチャットも止まります"
                }`}
              />
            ) : (
              <Card label="OpenRouter の残り" value="—" note="取得できません" />
            )}
          </div>

          {data.google && (
            <p
              className={`mb-6 p-3 rounded text-sm ${
                data.google.paused
                  ? "bg-amber-100 text-amber-800"
                  : "bg-green-50 text-green-900"
              }`}
            >
              合計のうち Google に直接つないだ分：
              {data.google.count.toLocaleString()} 回・{yen(data.google.cost)}
              （$
              {data.google.cost.toFixed(3)}
              、料金表からの計算）。クレジットの残りは Google
              の画面で確認してください。
              {data.google.paused &&
                " いまは Google に直接つなげず、OpenRouter を使っています。"}
              {!data.google.enabled && " いまは直接接続を使っていません。"}
            </p>
          )}

          <section className="mb-6 p-4 border border-border rounded-lg bg-background">
            <h2 className="text-lg font-bold mb-2">
              参加者による更新（新しい順に20件まで）
            </h2>
            {data.runs.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                この期間にはありません。
              </p>
            ) : (
              <table className="stack-table w-full text-sm">
                <thead>
                  <tr className="text-left border-b">
                    <th className="py-2 pr-4 font-medium">日時</th>
                    <th className="py-2 pr-4 font-medium">論点</th>
                    <th className="py-2 pr-4 font-medium">作ったもの</th>
                    <th className="py-2 pr-4 font-medium">結果</th>
                    <th className="py-2 font-medium text-right">費用</th>
                  </tr>
                </thead>
                <tbody>
                  {data.runs.map((r) => (
                    <tr key={r.id} className="border-b last:border-0 align-top">
                      <td className="py-2 pr-4 whitespace-nowrap">
                        {dateTime(r.startedAt)}
                      </td>
                      <td className="py-2 pr-4 font-medium">{r.title}</td>
                      <td className="py-2 pr-4">
                        {r.types.map((t) => PURPOSE_LABELS[t] ?? t).join("、")}
                      </td>
                      <td
                        className={`py-2 pr-4 whitespace-nowrap ${
                          r.state === "failed" || r.state === "stopped"
                            ? "text-red-600"
                            : ""
                        }`}
                      >
                        {STATE_LABELS[r.state]}
                      </td>
                      <td className="py-2 whitespace-nowrap md:text-right">
                        {yen(r.cost)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {purposeTable.length > 0 && (
            <section className="mb-6 p-4 border border-border rounded-lg bg-background">
              <h2 className="text-lg font-bold mb-2">使いみちごとの内訳</h2>
              <table className="stack-table w-full text-sm">
                <thead>
                  <tr className="text-left border-b">
                    <th className="py-2 pr-4 font-medium">使いみち</th>
                    <th className="py-2 pr-4 font-medium">参加者のボタン</th>
                    <th className="py-2 font-medium">それ以外</th>
                  </tr>
                </thead>
                <tbody>
                  {purposeTable.map((r) => (
                    <tr
                      key={r.purpose}
                      className="stack-pair border-b last:border-0"
                    >
                      <td className="py-2 pr-4 font-medium">
                        {PURPOSE_LABELS[r.purpose]}
                      </td>
                      <td className="py-2 pr-4" data-label="参加者のボタン">
                        {cell(r.participant)}
                      </td>
                      <td
                        className="py-2"
                        data-label={
                          REPORT_PURPOSES.includes(r.purpose)
                            ? "管理者が作成"
                            : "それ以外"
                        }
                      >
                        {cell(r.other)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-xs text-muted-foreground mt-2">
                回数は AI
                を呼び出した数です。意見まとめ・意見の共通点と違い・イラスト要約の「それ以外」は、管理画面から作った分です。
              </p>
            </section>
          )}

          {data.daily.length > 0 && (
            <section className="mb-6 p-4 border border-border rounded-lg bg-background">
              <h2 className="text-lg font-bold mb-2">日ごと</h2>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left border-b">
                    <th className="py-2 pr-2 font-medium">日付</th>
                    <th className="py-2 pr-2 font-medium text-right">
                      参加者の更新
                    </th>
                    <th className="py-2 pr-2 font-medium text-right">
                      その費用
                    </th>
                    <th className="py-2 font-medium text-right">費用の合計</th>
                  </tr>
                </thead>
                <tbody>
                  {data.daily.map((d) => (
                    <tr key={d.day} className="border-b last:border-0">
                      <td className="py-2 pr-2 whitespace-nowrap">
                        {d.day.slice(5).replace("-", "/")}
                      </td>
                      <td className="py-2 pr-2 text-right">{d.runs} 回</td>
                      <td className="py-2 pr-2 text-right">
                        {yen(d.participantCost)}
                      </td>
                      <td className="py-2 text-right">{yen(d.cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          <ul className="text-xs text-muted-foreground list-disc pl-5 space-y-1">
            <li>円は 1ドル={YEN_PER_USD}円で計算した目安です。</li>
            {data.account?.used != null && (
              <li>
                記録を始める前も含めた、この API キーの使用額の合計は $
                {data.account.used.toFixed(2)}（{yen(data.account.used)}
                ）です。
              </li>
            )}
            <li>
              意見の類似検索に使う「埋め込み」と、途中で打ち切った応答の費用は、上の内訳に入りません。
            </li>
            {unknown > 0 && (
              <li>
                金額が分からなかった呼び出しが {unknown}{" "}
                回あります。費用には入っていません。
              </li>
            )}
          </ul>
        </>
      )}
    </div>
  );
};

export default AiUsage;
