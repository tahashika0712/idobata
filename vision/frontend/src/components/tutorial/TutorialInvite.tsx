// [tahashika] はじめて来た人にチュートリアルをすすめる案内（上流には無い追加）
// トップページでは真ん中に、ほかのページを直接開いた人には、じゃまにならないように小さく出す。
// メニューの「チュートリアル」と /tutorial（どちらも /top?tutorial=1 に移る）からは、聞かずに始める。
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useScrollLock } from "../../hooks/useScrollLock";
import {
  getTutorialSeen,
  markTutorialSeen,
} from "../../lib/tahashika/tutorial";
import { useTutorial } from "./TutorialContext";
import { GIVE_UP_MS, GuideCard, isTopReady } from "./TutorialOverlay";

export const TutorialInvite = () => {
  const { step, start } = useTutorial();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [seenState, setSeenState] = useState(getTutorialSeen);
  const seen = seenState === "latest";
  const renewed = seenState === "old"; // 前の内容のときに見た人
  const [starting, setStarting] = useState(false);
  const [failed, setFailed] = useState(false);

  const begin = async () => {
    setStarting(true);
    setFailed(false);
    const ok = await start(pathname === "/top" && !seen);
    setStarting(false);
    setFailed(!ok);
    if (ok) setSeenState("latest");
  };
  const dismiss = () => {
    markTutorialSeen();
    setSeenState("latest");
    setFailed(false);
  };

  const requested = params.get("tutorial") !== null;
  const beginRef = useRef(begin);
  beginRef.current = begin;
  useEffect(() => {
    if (!requested) return;
    navigate("/top", { replace: true }); // 再読み込みで、また始まらないようにする
    beginRef.current();
  }, [requested, navigate]);

  // メニューから始めて失敗したときは、一度見た人にも知らせる
  const wanted = !step && !requested && (!seen || (failed && !starting));
  const onTop = pathname === "/top";

  // トップページの中身が出るまで待つ。待たないと、読み込み中に暗くなってしまう
  const [topReady, setTopReady] = useState(false);
  useEffect(() => {
    if (!wanted || !onTop) return;
    const startedAt = Date.now();
    const timer = setInterval(() => {
      if (!isTopReady() && Date.now() - startedAt < GIVE_UP_MS) return;
      setTopReady(true);
      clearInterval(timer);
    }, 100);
    return () => clearInterval(timer);
  }, [wanted, onTop]);

  const visible = wanted && (!onTop || topReady);
  useScrollLock(visible && onTop);
  if (!visible) return null;

  const failure = failed && (
    <span className="mt-1 block text-xs text-red-600">
      始められませんでした。少し待ってから、もう一度押してください。
    </span>
  );
  const startButton = (
    <button
      type="button"
      onClick={begin}
      disabled={starting}
      className="rounded-lg bg-blue-500 px-4 py-2 text-sm font-bold text-white hover:bg-blue-600 disabled:opacity-60"
    >
      {starting ? "準備中…" : onTop ? "チュートリアルを始める" : "始める"}
    </button>
  );

  if (onTop) {
    return (
      <dialog
        open
        aria-label="チュートリアル"
        // 先に元の画面を見せてから、ゆっくり暗くする
        className="animate-in fade-in-0 fill-mode-both delay-700 duration-1000 fixed inset-0 z-[100] m-0 flex h-full max-h-none w-full max-w-none items-center bg-black/60 p-0"
      >
        {/* ページが横にはみ出していても、見えている幅の中央に置く */}
        <div className="flex w-screen justify-center px-4">
          <div className="w-full max-w-[380px]">
            <GuideCard
              actions={
                <>
                  <button
                    type="button"
                    onClick={dismiss}
                    className="px-3 py-2 text-sm text-gray-600 underline"
                  >
                    あとで
                  </button>
                  {startButton}
                </>
              }
            >
              <strong className="block text-lg text-gray-900">
                {renewed ? (
                  <>
                    チュートリアルが
                    <br />
                    より親切になりました！
                  </>
                ) : (
                  "いどばたへようこそ！"
                )}
              </strong>
              {renewed
                ? "いどばたが何のためのもので、どんな作りなのかを、絵と図で紹介します。3分ほどで終わります。"
                : "はじめての方は、3分ほどのチュートリアルで、いどばたの紹介を読んで、使い方を試せます。"}
              {failure}
            </GuideCard>
          </div>
        </div>
      </dialog>
    );
  }

  return (
    // スマホでは「AIと対話を開始する」（高さ 80px）の上、PC では左下
    <div className="fixed bottom-[92px] left-3 right-3 z-40 rounded-xl border border-blue-300 bg-white p-3 shadow-lg sm:right-auto sm:w-[360px] xl:bottom-4">
      <div className="flex items-center gap-2">
        <img
          src="/images/idobata-logo.svg"
          alt=""
          className="h-8 w-8 flex-shrink-0"
        />
        <p className="min-w-0 flex-1 text-xs leading-relaxed text-gray-800">
          {renewed
            ? "チュートリアルがより親切になりました！ 絵と図で、3分ほどで分かります。"
            : "はじめてですか？ 3分ほどのチュートリアルで使い方を試せます。"}
          {failure}
        </p>
        {startButton}
        <button
          type="button"
          onClick={dismiss}
          aria-label="案内を閉じる"
          className="p-1 text-gray-500"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
};
