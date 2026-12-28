// [tahashika] 管理画面「エラー確認」（上流には無い追加）
// 利用者の画面に出るエラーコードの発生状況と、原因・対処をまとめて見る。10 秒ごとに自動更新。
// コードを決めているのは backend/services/errorLog.js・middleware と frontend/services/api/apiError.ts。
import { useCallback, useEffect, useState } from "react";
import type { FC } from "react";
import { Link } from "react-router-dom";
import { adminFetch } from "../services/tahashika/adminApi";

interface ErrorGroup {
  code: string;
  lastHour: number;
  lastTenMinutes: number;
  users: number;
  lastAt: number;
  lastDetail?: string;
}
interface ErrorEvent {
  at: number;
  code: string;
  where: string;
  detail: string;
}
interface ErrorsResponse {
  now: number;
  groups: ErrorGroup[];
  recent: ErrorEvent[];
}
interface CodeInfo {
  code: string;
  title: string;
  cause: string;
  action: string;
  link?: { to: string; label: string };
}

const ACCESS = { to: "/access", label: "公開・アクセス設定を開く" };
const MODELS = { to: "/ai-models", label: "AI モデル設定を開く" };

const CODES: CodeInfo[] = [
  {
    code: "A1",
    title: "AI の残高・上限切れ",
    cause: "OpenRouter の残高か、API キーの利用上限が足りません。",
    action:
      "OpenRouter で残高を追加し、API キーの上限も上げてください。両方に余裕が必要です。増やせば自動で直ります（再起動は不要）。",
  },
  {
    code: "A2",
    title: "AI のキーが無効",
    cause: "OpenRouter の API キーが無効、または削除されています。",
    action:
      "OpenRouter でキーが有効か確認してください。作り直した場合は、サーバーの .env のキーを差し替えて再起動します。",
  },
  {
    code: "A3",
    title: "AI が混雑",
    cause: "AI の提供元が混み合っていて、一時的に断られています。",
    action:
      "数分待っても続くときは、「チャット」のモデルを別のものに切り替えてください。",
    link: MODELS,
  },
  {
    code: "A4",
    title: "AI サービスの障害・接続できない",
    cause:
      "OpenRouter か AI の提供元の障害、またはサーバーのインターネット接続の問題です。",
    action:
      "まず「チャット」のモデルを別のものに切り替えてください。直らなければ、サーバーの PC がインターネットにつながっているか確認します。",
    link: MODELS,
  },
  {
    code: "A5",
    title: "AI モデルの設定ミス",
    cause: "選んでいるモデルが提供終了か、使えない設定になっています。",
    action: "別のモデルに切り替え、「接続テスト」で確認してください。",
    link: MODELS,
  },
  {
    code: "A6",
    title: "AI の返事が空・不正",
    cause: "AI が空の返事や、決めた形になっていない返事を返しました。",
    action:
      "たまに出るだけなら問題ありません。続くときは別のモデルに切り替えてください。",
    link: MODELS,
  },
  {
    code: "A7",
    title: "Google に直接つなげない",
    cause:
      "Google の残高・クレジット切れ、キーの問題、混雑などで、Google への直接接続に失敗しました。自動で OpenRouter に切り替えたので、これだけなら利用者には影響しません。",
    action:
      "続くときは、Google AI Studio の「Billing」で残高とキーを確認してください。OpenRouter の残高が減りやすくなります。",
    link: MODELS,
  },
  {
    code: "L1",
    title: "送りすぎ（1人・1分）",
    cause: "1人が、1分あたりの上限を超えて送りました。",
    action:
      "1分以内に自動で直ります。普通に使っている人に出るなら、「1人あたりのチャット送信」を増やしてください。",
    link: ACCESS,
  },
  {
    code: "L2",
    title: "送りすぎ（同じ回線・1分）",
    cause:
      "同じ Wi-Fi を使う人の合計が、1分あたりの上限を超えました。イベント会場で起きやすいエラーです。",
    action:
      "モードを「イベント中」に切り替えるか、「同じ回線からのチャット送信」を増やしてください。",
    link: ACCESS,
  },
  {
    code: "L3",
    title: "一時停止中（1人・2段階目）",
    cause: "1人が、1時間あたりの上限を超えて送りました。",
    action:
      "決めた時間が過ぎると自動で直ります。すぐ使えるようにするには「すべて解除する」を押してください。",
    link: ACCESS,
  },
  {
    code: "L4",
    title: "一時停止中（同じ回線・2段階目）",
    cause:
      "同じ Wi-Fi の合計が、1時間あたりの上限を超えました。その Wi-Fi の全員が送れません。",
    action:
      "「すべて解除する」を押し、モードを「イベント中」に切り替えてください。",
    link: ACCESS,
  },
  {
    code: "S1",
    title: "サーバー内部のエラー",
    cause: "いどばたのプログラムかデータベースで問題が起きました。",
    action:
      "1回だけなら様子を見てください。続くときは、サーバーの PC でいどばたを再起動します。",
  },
  {
    code: "S2",
    title: "サーバーに届いていない",
    cause:
      "いどばたが止まっているか、公開（トンネル）が切れています。サーバーに届かないので、件数には出ません。",
    action:
      "サーバーの PC の電源・スリープ・Docker・ネットを確認し、必要ならもう一度公開してください。",
  },
  {
    code: "N1",
    title: "利用者の通信エラー",
    cause:
      "利用者の端末がインターネットにつながっていません。サーバーに届かないので、件数には出ません。",
    action:
      "その人の Wi-Fi や電波を確認してください。大勢に出るなら、会場の Wi-Fi かサーバー側の回線の問題です。",
  },
  {
    code: "N2",
    title: "時間切れ（30秒）",
    cause: "AI の返事が30秒以内に終わりませんでした。",
    action:
      "続くときは、「チャット」を速いモデルに切り替えるか、考える量を「少なめ」にしてください。",
    link: MODELS,
  },
  {
    code: "C1",
    title: "会話の続きが送れない",
    cause: "会話が削除されたか、別の端末で始めた会話です。",
    action:
      "その人に、シークレットウィンドウか別のブラウザで開き直してもらうと、新しい会話を始められます。",
  },
  {
    code: "C2",
    title: "送信内容の不備",
    cause: "メッセージが空か、送られた形式が正しくありません。",
    action:
      "ページを再読み込みしてもらってください。大量に出るときは、いたずらの可能性があります。",
  },
];
const INFO = new Map(CODES.map((c) => [c.code, c]));

const time = (t: number) =>
  new Date(t).toLocaleTimeString("ja-JP", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

const Code: FC<{ code: string }> = ({ code }) => (
  <span className="inline-block px-2 py-0.5 rounded bg-gray-800 text-white font-mono font-bold">
    {code}
  </span>
);

const ActionLink: FC<{ info?: CodeInfo }> = ({ info }) =>
  info?.link ? (
    <Link
      to={info.link.to}
      className="ml-1 text-primary underline whitespace-nowrap"
    >
      {info.link.label}
    </Link>
  ) : null;

const ErrorMonitor: FC = () => {
  const [data, setData] = useState<ErrorsResponse | null>(null);
  const [failed, setFailed] = useState("");

  const load = useCallback(async () => {
    try {
      setData(
        await adminFetch<ErrorsResponse>("/api/admin/access-settings/errors")
      );
      setFailed("");
    } catch (e) {
      setFailed((e as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 10000);
    return () => clearInterval(id);
  }, [load]);

  return (
    <div className="max-w-4xl">
      <h1 className="text-2xl font-bold mb-2">エラー確認</h1>
      <p className="text-sm text-muted-foreground mb-6">
        利用者の画面に出たエラーコードと、原因・対処です。直近1時間分を10秒ごとに自動で更新します。
        {data && `（最終更新 ${time(data.now)}）`}
      </p>

      {failed && (
        <div className="mb-6 p-3 rounded bg-red-100 text-red-800 text-sm">
          最新の状況を取得できません（{failed}
          ）。続くときは、いどばたのサーバーが止まっている可能性があります。下の一覧の
          S2 を見てください。
        </div>
      )}

      {data && data.groups.length === 0 && !failed && (
        <div className="mb-6 p-4 rounded-lg bg-green-100 text-green-800">
          直近1時間に、記録されたエラーはありません。
        </div>
      )}

      {data?.groups.map((g) => {
        const info = INFO.get(g.code);
        const active = g.lastTenMinutes > 0;
        return (
          <section
            key={g.code}
            className={`mb-4 p-4 border rounded-lg ${active ? "border-red-400 bg-red-50" : "border-border bg-background"}`}
          >
            <div className="flex flex-wrap items-center gap-3 mb-2">
              <Code code={g.code} />
              <h2 className="text-lg font-bold">{info?.title || "不明"}</h2>
              <span
                className={`text-sm ${active ? "text-red-700 font-bold" : "text-muted-foreground"}`}
              >
                {active ? "10分以内に発生" : "いまは出ていません"}
              </span>
            </div>
            <p className="text-sm">
              <strong>原因：</strong>
              {info?.cause}
            </p>
            <p className="text-sm mt-1">
              <strong>対処：</strong>
              {info?.action}
              <ActionLink info={info} />
            </p>
            <p className="text-xs text-muted-foreground mt-2">
              直近10分 {g.lastTenMinutes} 回 / 直近1時間 {g.lastHour} 回
              {g.users > 0 && ` / ${g.users} 人`} / 最後 {time(g.lastAt)}
              {g.lastDetail && (
                <span className="block break-all">詳細：{g.lastDetail}</span>
              )}
            </p>
          </section>
        );
      })}

      {data && data.recent.length > 0 && (
        <details className="mb-6 p-4 border border-border rounded-lg bg-background">
          <summary className="cursor-pointer font-medium">
            発生した順に見る（新しい順に最大50件）
          </summary>
          <table className="w-full text-sm mt-3">
            <tbody>
              {data.recent.map((e, i) => (
                <tr key={`${e.at}-${i}`} className="border-t align-top">
                  <td className="py-1 pr-3 whitespace-nowrap">{time(e.at)}</td>
                  <td className="py-1 pr-3">{e.code}</td>
                  <td className="py-1 pr-3 whitespace-nowrap">{e.where}</td>
                  <td className="py-1 text-xs text-muted-foreground break-all">
                    {e.detail}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}

      <section className="mb-6 p-4 border border-border rounded-lg bg-background">
        <h2 className="text-lg font-bold">エラーコード一覧</h2>
        <p className="text-sm text-muted-foreground mb-2">
          A＝AI、L＝送信回数の制限、S＝サーバー、N＝通信、C＝会話
        </p>
        <table className="w-full text-sm">
          <tbody>
            {CODES.map((c) => (
              <tr key={c.code} className="border-t align-top">
                <td className="py-2 pr-3">
                  <Code code={c.code} />
                </td>
                <td className="py-2">
                  <div className="font-medium">{c.title}</div>
                  <div className="text-xs text-muted-foreground">{c.cause}</div>
                  <div className="text-xs mt-0.5">
                    対処：{c.action}
                    <ActionLink info={c} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
};

export default ErrorMonitor;
