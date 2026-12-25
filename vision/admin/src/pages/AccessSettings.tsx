// [tahashika] 管理画面「公開・アクセス設定」（上流には無い追加）
// 通常公開とイベント中で、チャットの回数制限などを切り替える。保存するとすぐ反映される（再起動不要）。
import { useEffect, useState } from "react";
import type { FC } from "react";
import { Button } from "../components/ui/button";
import { adminFetch } from "../services/tahashika/adminApi";

type Mode = "normal" | "event";
interface Profile {
  chatPerIpPerMinute: number;
  chatPerUserPerMinute: number;
  heavyPerIpPerHour: number;
  heavyPerUserPerHour: number;
  heavyBlockMinutes: number;
  topPageCacheSeconds: number;
}
interface Reflection {
  minOpinions: number;
  questionsPerDay: number;
}
interface Settings {
  mode: Mode;
  eventUntil: string | null;
  searchIndex: boolean;
  normal: Profile;
  event: Profile;
  reflection: Reflection;
}
interface AccessResponse {
  settings: Settings;
  activeMode: Mode;
  defaults: Record<Mode, Profile>;
  limits: Profile;
  blockedLastHour: number;
  stoppedNow: { users: number; lines: number };
  reflection: {
    defaults: Reflection;
    limits: Record<keyof Reflection, { min: number; max: number }>;
    usedToday: number;
  };
}

const REFLECTION_FIELDS: {
  key: keyof Reflection;
  label: string;
  unit: string;
  help: string;
}[] = [
  {
    key: "minOpinions",
    label: "押せるようになる意見の数",
    unit: "件以上",
    help: "会話からAIが取り出した本人の意見のうち、まだレポートに入っていないものを数えます。",
  },
  {
    key: "questionsPerDay",
    label: "1日に更新できる論点の数",
    unit: "個 / 日",
    help: "サイト全体の合計です。1回押すと論点1つを更新します。日本時間の0時に数え直します。0 でボタンを出しません。",
  },
];

const MODE_INFO: Record<Mode, { title: string; description: string }> = {
  normal: {
    title: "通常公開",
    description:
      "ふだんの公開用。いたずらや連投で AI の利用枠が減るのを防ぎます。",
  },
  event: {
    title: "イベント中",
    description:
      "会場に集まって使うとき用。会場の Wi-Fi では全員が同じ回線に見えるので、回線ごとの上限を大きくします。",
  },
};

interface Field {
  key: keyof Profile;
  label: string;
  unit: string;
  help: string;
}
const FIELD_GROUPS: { title: string; description: string; fields: Field[] }[] =
  [
    {
      title: "チャットの制限：1段階目",
      description: "短時間の連投を防ぎます。長くても1分待てば、また送れます。",
      fields: [
        {
          key: "chatPerIpPerMinute",
          label: "同じ回線からのチャット送信",
          unit: "回 / 分",
          help: "同じ Wi-Fi を使う人の合計です。イベントでは「参加人数 × 3」くらいを目安に。0 で制限なし。",
        },
        {
          key: "chatPerUserPerMinute",
          label: "1人あたりのチャット送信",
          unit: "回 / 分",
          help: "1 つの端末・ブラウザごとの上限です。0 で制限なし。",
        },
      ],
    },
    {
      title: "チャットの制限：2段階目（重め）",
      description:
        "1時間の回数を超えた人・回線は、決めた時間のあいだ送信できなくなります。",
      fields: [
        {
          key: "heavyPerIpPerHour",
          label: "同じ回線からの上限",
          unit: "回 / 時",
          help: "端末を変えながら大量に送る相手にも効きます。会場の全員が止まるおそれがあるので、イベント中は 0（使わない）がおすすめです。",
        },
        {
          key: "heavyPerUserPerHour",
          label: "1人あたりの上限",
          unit: "回 / 時",
          help: "1 つの端末・ブラウザごとの上限です。0 で使わない。",
        },
        {
          key: "heavyBlockMinutes",
          label: "送信を止める時間",
          unit: "分",
          help: "過ぎると自動で解除されます。",
        },
      ],
    },
    {
      title: "表示の速さ",
      description: "一斉にアクセスされたときの重さを防ぎます。",
      fields: [
        {
          key: "topPageCacheSeconds",
          label: "トップページの更新間隔",
          unit: "秒",
          help: "この秒数だけ同じデータを使い回し、一斉アクセスに強くします。新しい意見が出るのは、最大でこの秒数だけ遅れます。0 で使い回さない。",
        },
      ],
    },
  ];

/** Date → datetime-local の入力欄の形（この端末の時刻） */
const toLocalInput = (value: string | null): string => {
  if (!value) return "";
  const d = new Date(value);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
};

const hoursFromNow = (hours: number): string =>
  new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();

const AccessSettings: FC = () => {
  const [saved, setSaved] = useState<AccessResponse | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  const accept = (r: AccessResponse) => {
    // 終了時刻を過ぎたイベントは、画面でも通常公開として扱う
    const settings: Settings =
      r.activeMode === "normal"
        ? { ...r.settings, mode: "normal", eventUntil: null }
        : r.settings;
    setSaved({ ...r, settings });
    setDraft(settings);
  };

  // 最初の 1 回だけ読み込む
  useEffect(() => {
    adminFetch<AccessResponse>("/api/admin/access-settings")
      .then(accept)
      .catch((e) => setMessage({ ok: false, text: e.message }));
  }, []);

  if (!saved || !draft) {
    return (
      <div className="p-4">{message ? message.text : "読み込み中..."}</div>
    );
  }

  const dirty = JSON.stringify(saved.settings) !== JSON.stringify(draft);
  const update = (patch: Partial<Settings>) => {
    setDraft({ ...draft, ...patch });
    setMessage(null);
  };

  const save = async () => {
    setSaving(true);
    setMessage(null);
    try {
      accept(
        await adminFetch<AccessResponse>("/api/admin/access-settings", {
          method: "PUT",
          body: draft,
        })
      );
      setMessage({ ok: true, text: "保存しました。すぐに反映されます。" });
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    } finally {
      setSaving(false);
    }
  };

  // 解除は設定の保存とは別。編集中の内容は残す
  const release = async () => {
    try {
      const r = await adminFetch<AccessResponse>(
        "/api/admin/access-settings/release",
        { method: "POST", body: {} }
      );
      setSaved({ ...saved, stoppedNow: r.stoppedNow });
      setMessage({ ok: true, text: "すべて解除しました。" });
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    }
  };
  const stopped = saved.stoppedNow.users + saved.stoppedNow.lines;

  return (
    <div className="max-w-4xl">
      <h1 className="text-2xl font-bold mb-2">公開・アクセス設定</h1>
      <p className="text-sm text-muted-foreground mb-6">
        いま有効なのは「
        <strong className="text-foreground">
          {MODE_INFO[saved.activeMode].title}
        </strong>
        」です
        {saved.activeMode === "event" &&
          (saved.settings.eventUntil
            ? `（${new Date(saved.settings.eventUntil).toLocaleString("ja-JP", { dateStyle: "short", timeStyle: "short" })} に通常公開へ自動で戻ります）`
            : "（手動で戻すまで続きます）")}
        。直近1時間に、送りすぎで断った回数: {saved.blockedLastHour} 回
      </p>
      {stopped > 0 && (
        <div className="mb-6 p-3 rounded bg-amber-100 text-amber-900 text-sm flex flex-wrap items-center gap-3">
          <span>
            2段階目の制限で送信を止めています：{saved.stoppedNow.users} 人、
            {saved.stoppedNow.lines} 回線
          </span>
          <Button type="button" variant="outline" size="sm" onClick={release}>
            すべて解除する
          </Button>
        </div>
      )}

      <section className="mb-6 p-4 border border-border rounded-lg bg-background">
        <h2 className="text-lg font-bold mb-3">モード</h2>
        <div className="grid gap-3 md:grid-cols-2">
          {(["normal", "event"] as Mode[]).map((mode) => (
            <label
              key={mode}
              className={`block p-3 border rounded-lg cursor-pointer ${
                draft.mode === mode
                  ? "border-primary bg-primary/10"
                  : "border-border"
              }`}
            >
              <span className="flex items-center gap-2 font-medium">
                <input
                  type="radio"
                  name="mode"
                  checked={draft.mode === mode}
                  onChange={() =>
                    update({
                      mode,
                      eventUntil: mode === "event" ? hoursFromNow(6) : null,
                    })
                  }
                />
                {MODE_INFO[mode].title}
              </span>
              <span className="block text-sm text-muted-foreground mt-1">
                {MODE_INFO[mode].description}
              </span>
            </label>
          ))}
        </div>

        {draft.mode === "event" && (
          <div className="mt-4">
            <label htmlFor="event-until" className="block text-sm font-medium">
              通常公開に自動で戻す時刻
            </label>
            <div className="flex flex-wrap items-center gap-2 mt-1">
              <input
                id="event-until"
                type="datetime-local"
                value={toLocalInput(draft.eventUntil)}
                onChange={(e) =>
                  update({
                    eventUntil: e.target.value
                      ? new Date(e.target.value).toISOString()
                      : null,
                  })
                }
                className="px-3 py-2 border border-input rounded text-sm"
              />
              {[3, 6, 12].map((h) => (
                <Button
                  key={h}
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => update({ eventUntil: hoursFromNow(h) })}
                >
                  {h}時間後
                </Button>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => update({ eventUntil: null })}
              >
                手動で戻す
              </Button>
            </div>
            {!draft.eventUntil && (
              <p className="text-sm text-amber-600 mt-1">
                自動では戻りません。イベントが終わったら「通常公開」に戻してください。
              </p>
            )}
          </div>
        )}
      </section>

      <section className="mb-6 p-4 border border-border rounded-lg bg-background">
        <h2 className="text-lg font-bold mb-1">モードごとの設定</h2>
        <div className="overflow-x-auto">
          <table className="stack-table w-full text-sm">
            <thead>
              <tr className="text-left border-b">
                <th className="py-2 pr-4 font-medium">項目</th>
                <th className="py-2 pr-4 font-medium">通常公開</th>
                <th className="py-2 font-medium">イベント中</th>
              </tr>
            </thead>
            {FIELD_GROUPS.map((g) => (
              <tbody key={g.title}>
                <tr>
                  <td colSpan={3} className="pt-5 pb-1">
                    <div className="font-bold">{g.title}</div>
                    <div className="text-xs text-muted-foreground">
                      {g.description}
                    </div>
                  </td>
                </tr>
                {g.fields.map((f) => (
                  <tr
                    key={f.key}
                    className="stack-pair border-b last:border-0 align-top"
                  >
                    <td className="py-3 pr-4">
                      <div className="font-medium">{f.label}</div>
                      <div className="text-xs text-muted-foreground">
                        {f.help}
                      </div>
                    </td>
                    {(["normal", "event"] as Mode[]).map((mode) => (
                      <td
                        key={mode}
                        data-label={MODE_INFO[mode].title}
                        className="py-3 pr-4 whitespace-nowrap"
                      >
                        <input
                          type="number"
                          min={0}
                          max={saved.limits[f.key]}
                          aria-label={`${f.label}（${MODE_INFO[mode].title}）`}
                          value={draft[mode][f.key]}
                          onChange={(e) =>
                            update({
                              [mode]: {
                                ...draft[mode],
                                [f.key]: Math.trunc(Number(e.target.value)),
                              },
                            })
                          }
                          className="w-20 md:w-24 px-2 py-2 md:py-1 border border-input rounded"
                        />{" "}
                        {f.unit}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mt-2"
          onClick={() => update(saved.defaults)}
        >
          数値を初期値に戻す
        </Button>
      </section>

      <section className="mb-6 p-4 border border-border rounded-lg bg-background">
        <h2 className="text-lg font-bold mb-1">参加者によるレポートの更新</h2>
        <p className="text-sm text-muted-foreground mb-3">
          意見がたまった参加者のチャット欄に「自分の意見をレポートに反映する」ボタンを出し、意見まとめ・意見の共通点と違い・イラスト要約を作り直せるようにします。イベント中は、いつも出しません。今日使った数:{" "}
          <strong className="text-foreground">
            {saved.reflection.usedToday} 個
          </strong>
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          {REFLECTION_FIELDS.map((f) => (
            <label key={f.key} className="block text-sm">
              <span className="font-medium">{f.label}</span>
              <span className="block my-1">
                <input
                  type="number"
                  min={saved.reflection.limits[f.key].min}
                  max={saved.reflection.limits[f.key].max}
                  value={draft.reflection[f.key]}
                  onChange={(e) =>
                    update({
                      reflection: {
                        ...draft.reflection,
                        [f.key]: Math.trunc(Number(e.target.value)),
                      },
                    })
                  }
                  className="w-20 md:w-24 px-2 py-2 md:py-1 border border-input rounded"
                />{" "}
                {f.unit}
              </span>
              <span className="block text-xs text-muted-foreground">
                {f.help}
              </span>
            </label>
          ))}
        </div>
      </section>

      <section className="mb-6 p-4 border border-border rounded-lg bg-background">
        <h2 className="text-lg font-bold mb-2">検索エンジン</h2>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={draft.searchIndex}
            onChange={(e) => update({ searchIndex: e.target.checked })}
          />
          利用者向けの画面を Google などの検索結果に載せてよい
        </label>
        <p className="text-xs text-muted-foreground mt-1">
          モードに関係なく効きます。オフにしても、すでに載っているページが消えるまでには数日〜数週間かかることがあります。URL
          を知っている人は引き続き見られます。この管理画面は、いつも載せない設定です。
        </p>
      </section>

      <div className="sticky z-10 -bottom-4 md:-bottom-6 bg-background py-3 border-t flex flex-wrap items-center gap-3">
        <Button type="button" onClick={save} disabled={!dirty || saving}>
          {saving ? "保存中..." : "保存する"}
        </Button>
        {dirty && (
          <>
            <Button
              type="button"
              variant="ghost"
              onClick={() => update(saved.settings)}
            >
              変更を取り消す
            </Button>
            <span className="text-sm text-amber-600">
              未保存の変更があります
            </span>
          </>
        )}
        {message && (
          <span
            className={`text-sm ${message.ok ? "text-green-700" : "text-red-600"}`}
          >
            {message.text}
          </span>
        )}
      </div>
    </div>
  );
};

export default AccessSettings;
