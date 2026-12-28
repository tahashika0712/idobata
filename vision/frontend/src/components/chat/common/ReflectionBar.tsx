// [tahashika] チャット欄の「自分の意見をレポートに反映する」ボタン（上流には無い追加）
// 出すかどうか・押せるかどうかはサーバーが決める（イベント中は hidden が返る）。
import { Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { useAuth } from "../../../contexts/AuthContext";
import {
  type ReflectionStatus,
  apiClient,
} from "../../../services/api/apiClient";
import { useTutorial } from "../../tutorial/TutorialContext";
import { Button } from "../../ui/button";

// 発言のあと、意見の抽出と論点への紐付けが終わるころに確かめ直す
const RECHECK_MS = [8000, 20000, 45000];
const RUNNING_POLL_MS = 8000;

interface ReflectionBarProps {
  /** 変わるたびに状態を確かめ直す（メッセージの数） */
  activity: number;
}

export const ReflectionBar = (props: ReflectionBarProps) => {
  const { step, notify } = useTutorial();
  if (step !== "reflect" && step !== "explain") return <LiveBar {...props} />;
  // はじめての人向けの体験：見本のボタン。押してもレポートは作らない
  return (
    <div
      data-tutorial="reflection"
      className="mx-4 mt-2 rounded-xl border border-blue-200 bg-white px-3 py-2"
    >
      <Button
        type="button"
        onClick={() => notify("reflect")}
        disabled={step === "explain"}
        className="h-auto min-h-10 w-full gap-2 whitespace-normal rounded-lg bg-blue-500 px-3 py-2 text-sm font-bold text-white hover:bg-blue-600"
      >
        <RefreshCw className="h-4 w-4 flex-shrink-0" />
        自分の意見をレポートに反映する（3件）
      </Button>
    </div>
  );
};

const LiveBar = ({ activity }: ReflectionBarProps) => {
  const { themeId } = useParams<{ themeId: string }>();
  const { user } = useAuth();
  const userId = user?.id;
  const [status, setStatus] = useState<ReflectionStatus | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(false);
  // 古い問い合わせの返事で、新しい状態を上書きしない
  const latestRequest = useRef(0);

  const refresh = useCallback(async () => {
    if (!themeId || !userId) return;
    const request = ++latestRequest.current;
    const result = await apiClient.getReflection(themeId, userId);
    if (request !== latestRequest.current) return;
    if (result.isOk()) setStatus(result.value);
  }, [themeId, userId]);

  useEffect(() => {
    refresh();
    const timers = RECHECK_MS.map((ms) => setTimeout(refresh, ms));
    return () => timers.forEach(clearTimeout);
  }, [refresh, activity]);

  const running = status?.state === "running";
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(refresh, RUNNING_POLL_MS);
    return () => clearInterval(timer);
  }, [running, refresh]);

  if (!status || status.state === "hidden" || !themeId || !userId) return null;

  const start = async () => {
    setSending(true);
    setError(false);
    const request = ++latestRequest.current;
    const result = await apiClient.startReflection(themeId, userId);
    if (request === latestRequest.current) {
      if (result.isOk()) setStatus(result.value);
      else setError(true);
    }
    setSending(false);
  };

  const { state, job, count = 0, needed = 0 } = status;
  const jobLink = job && (
    <a
      href={`/themes/${themeId}/questions/${job.questionId}`}
      className="font-bold text-blue-600 underline"
    >
      「{job.title}」
    </a>
  );

  return (
    <div
      className="mx-4 mt-2 rounded-xl border border-blue-200 bg-white px-3 py-2 text-xs leading-relaxed text-gray-700"
      aria-live="polite"
    >
      {state === "running" ? (
        <div className="flex items-start gap-2">
          <Loader2 className="mt-0.5 h-4 w-4 flex-shrink-0 animate-spin text-blue-500" />
          <p>
            {jobLink}のレポートに、あなたの意見を反映しています。
            <strong className="block">
              レポート・イラストの生成には時間がかかります。
            </strong>
            画面を閉じても作成は続きます。
          </p>
        </div>
      ) : (
        <>
          {job?.state === "done" && (
            <p className="mb-1">{jobLink}のレポートを更新しました。</p>
          )}
          {job?.state === "failed" && (
            <p className="mb-1 text-red-600">
              レポートの一部を作成できませんでした。意見は保存されています。
            </p>
          )}
          {state === "collecting" && (
            <p>
              あと<strong>{needed - count}件</strong>
              意見が集まると、レポートに反映できます。
            </p>
          )}
          {state === "full" && (
            <p>
              今日のレポートの更新は終わりました。意見は保存されていて、次の更新で反映されます。
            </p>
          )}
          {state === "busy" && (
            <p>
              いま、ほかのレポートを作成しています。しばらくすると反映できます。
            </p>
          )}
          {state === "ready" && (
            <Button
              type="button"
              onClick={start}
              disabled={sending}
              className="h-auto min-h-10 w-full gap-2 whitespace-normal rounded-lg bg-blue-500 px-3 py-2 text-sm font-bold text-white hover:bg-blue-600"
            >
              <RefreshCw
                className={`h-4 w-4 flex-shrink-0 ${sending ? "animate-spin" : ""}`}
              />
              自分の意見をレポートに反映する（{count}件）
            </Button>
          )}
          {error && (
            <p className="mt-1 text-red-600">
              始められませんでした。少し待ってから、もう一度押してください。
            </p>
          )}
        </>
      )}
    </div>
  );
};
