// [tahashika] はじめての人向けの体験：いま触るところだけを明るくする暗幕と、案内の吹き出し（上流には無い追加）
// 明るい所のまわりを 4 枚の暗い板で囲む。板が触った操作を受け止めるので、ほかの場所は反応しない。
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ENOUGH_REPLIES,
  STEP_COUNT,
  STEP_NUMBERS,
  type TutorialStep,
  placeBubble,
} from "../../lib/tahashika/tutorial";
import { useTutorial } from "./TutorialContext";

const HELLO = "こんにちは";
const EXAMPLE = "休みの日は、つい家事や用事で終わってしまいます";
const STUCK_MS = 20 * 1000; // 返事や表示がこれだけ来なければ、先へ進むボタンを出す
const SETTLE_MS = 2500; // 読み込みで位置がずれる間は、対象が見えるように動かし続ける
const HEADER = 90;
const RING = 6;

/** 明るくする場所（data-tutorial の値）。無ければ全体を暗くする */
const TARGETS: Partial<Record<TutorialStep, string>> = {
  theme: "theme",
  question: "question",
  open: "chat-open",
  hello: "chat-input",
  talk: "chat",
  reflect: "reflection",
  explain: "reflection",
  illustration: "illustration",
};
const SCROLL_TO: TutorialStep[] = ["theme", "question", "illustration"];

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const findTarget = (step: TutorialStep): HTMLElement | null => {
  const name = TARGETS[step];
  if (!name) return null;
  const found = document.querySelectorAll<HTMLElement>(
    `[data-tutorial="${name}"]`
  );
  return [...found].find((el) => el.offsetWidth > 0) ?? null;
};

const getView = (): Box => {
  const v = window.visualViewport;
  return v
    ? { left: v.offsetLeft, top: v.offsetTop, width: v.width, height: v.height }
    : { left: 0, top: 0, width: innerWidth, height: innerHeight };
};

const same = (a: Box | null, b: Box | null) =>
  a === b ||
  (!!a &&
    !!b &&
    a.left === b.left &&
    a.top === b.top &&
    a.width === b.width &&
    a.height === b.height);

/** 対象と画面の位置を、毎フレーム追いかける */
function useTracking(step: TutorialStep) {
  const [state, setState] = useState<{
    target: Box | null;
    view: Box;
    paused: boolean;
  }>(() => ({ target: null, view: getView(), paused: false }));

  useEffect(() => {
    let frame = 0;
    let touched = false;
    const startedAt = performance.now();
    const onTouch = () => {
      touched = true;
    };
    window.addEventListener("wheel", onTouch, { passive: true });
    window.addEventListener("touchstart", onTouch, { passive: true });

    const update = () => {
      frame = requestAnimationFrame(update);
      const el = findTarget(step);
      const view = getView();
      if (
        el &&
        !touched &&
        SCROLL_TO.includes(step) &&
        performance.now() - startedAt < SETTLE_MS
      ) {
        const { top, height } = el.getBoundingClientRect();
        const room = view.height - HEADER;
        const wanted = HEADER + Math.max(0, (room - height) / 3);
        if (Math.abs(top - wanted) > 2) {
          window.scrollBy({ top: top - wanted, behavior: "instant" });
        }
      }
      const r = el?.getBoundingClientRect();
      const target = r
        ? {
            left: r.left - RING,
            top: r.top - RING,
            width: r.width + RING * 2,
            height: r.height + RING * 2,
          }
        : null;
      // イラストを大きく開いている間は、案内を隠す
      const paused = !!document.querySelector("[data-tutorial-pause]");
      setState((prev) =>
        same(prev.target, target) &&
        same(prev.view, view) &&
        prev.paused === paused
          ? prev
          : { target, view, paused }
      );
    };
    update();
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("wheel", onTouch);
      window.removeEventListener("touchstart", onTouch);
    };
  }, [step]);

  return state;
}

const PRIMARY =
  "rounded-lg bg-blue-500 px-4 py-2 text-sm font-bold text-white hover:bg-blue-600";
const SECONDARY =
  "rounded-lg border border-blue-500 bg-white px-3 py-2 text-sm font-bold text-blue-600 hover:bg-blue-50";

/** ロゴの付いた吹き出し。最初の案内（TutorialInvite）でも使う */
export const GuideCard = ({
  children,
  actions,
  progress,
  onSkip,
}: {
  children: ReactNode;
  actions?: ReactNode;
  progress?: number | null;
  onSkip?: () => void;
}) => (
  // aria-live を付けた要素は、チャット（モーダル）が開いている間も読み上げの対象に残る。ボタンも含めるため、一番外に付ける
  <div
    className="rounded-2xl bg-white p-3 text-left shadow-xl"
    role="note"
    aria-live="polite"
  >
    <div className="flex gap-3">
      <img
        src="/images/idobata-logo.svg"
        alt=""
        className="h-10 w-10 flex-shrink-0"
      />
      <div className="min-w-0 flex-1 text-sm leading-relaxed text-gray-800">
        {children}
      </div>
    </div>
    <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
      {progress && (
        <span className="mr-auto text-xs text-gray-500">
          {progress} / {STEP_COUNT}
        </span>
      )}
      {onSkip && (
        <button
          type="button"
          onClick={onSkip}
          className="px-2 py-2 text-xs text-gray-500 underline"
        >
          スキップ
        </button>
      )}
      {actions}
    </div>
  </div>
);

const Title = ({ children }: { children: ReactNode }) => (
  <strong className="block text-base text-gray-900">{children}</strong>
);

const ActiveOverlay = ({ step }: { step: TutorialStep }) => {
  const { info, replies, returnTo, next, finish, fillDraft } = useTutorial();
  const { target, view, paused } = useTracking(step);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    const el = bubbleRef.current;
    if (!el || paused) return;
    const measure = () =>
      setSize({ width: el.offsetWidth, height: el.offsetHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [paused]);

  // 段階が進むか返事が来るたびに、待ち時間を数え直す
  useEffect(() => {
    setStuck(false);
    const timer = setTimeout(() => setStuck(true), STUCK_MS);
    return () => clearTimeout(timer);
  }, [step, replies]);

  // キーボードでの操作も、明るい所と吹き出しだけに効かせる
  useEffect(() => {
    if (paused) return;
    const guard = (e: MouseEvent) => {
      const at = e.target as Node;
      if (bubbleRef.current?.contains(at) || findTarget(step)?.contains(at)) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
    };
    document.addEventListener("click", guard, true);
    return () => document.removeEventListener("click", guard, true);
  }, [step, paused]);

  if (paused) return null;

  const nextButton = (label = "次へ") => (
    <button type="button" className={PRIMARY} onClick={next}>
      {label}
    </button>
  );
  const fillButton = (text: string, label: string) => (
    <button type="button" className={SECONDARY} onClick={() => fillDraft(text)}>
      {label}
    </button>
  );

  let body: ReactNode;
  let actions: ReactNode = stuck && nextButton("先へ進む");
  switch (step) {
    case "intro":
      body = (
        <>
          <Title>いどばたは、AI と話して意見を届ける場所です</Title>
          <p className="mt-1">
            思ったことを話すと、AI
            が意見として整理します。集まったみんなの意見は、レポートやイラストにまとまります。
          </p>
        </>
      );
      actions = nextButton("さっそく触ってみる");
      break;
    case "theme":
      body = (
        <>
          <Title>まず、話すテーマを選びます</Title>
          練習用のテーマを用意しました。明るくなっているカードを押してください。
        </>
      );
      break;
    case "question":
      body = (
        <>
          <Title>次に、論点を選びます</Title>
          論点は、テーマの中で話し合いたいことです。カードを押してください。
        </>
      );
      break;
    case "open":
      body = (
        <>
          <Title>AI に話しかけてみましょう</Title>
          下の「AIと対話を開始する」を押してください。
        </>
      );
      break;
    case "hello":
      body = (
        <>
          <Title>まずは「こんにちは」と送ってみましょう</Title>
          入力したら「↑」で送れます。
        </>
      );
      actions = (
        <>
          {fillButton(HELLO, "代わりに入力する")}
          {actions}
        </>
      );
      break;
    case "talk":
      if (replies === 0) {
        body = "送れました！ AI の返事を待っています…";
      } else if (replies < ENOUGH_REPLIES) {
        body = (
          <>
            <Title>そのまま続けて話してみましょう</Title>
            休みの日にしたいことや、困っていることなど、何でも大丈夫です。
          </>
        );
        actions = (
          <>
            {fillButton(EXAMPLE, "例文を入れる")}
            {actions}
          </>
        );
      } else {
        body = (
          <>
            <Title>その調子です！</Title>
            もう少し話しても、次へ進んでも大丈夫です。
          </>
        );
        actions = nextButton();
      }
      break;
    case "reflect":
      body = (
        <>
          <Title>意見がたまると、このボタンが出ます</Title>
          自分の意見を、みんなのレポートに加えるボタンです。押してみましょう。
        </>
      );
      break;
    case "explain":
      body = (
        <>
          <Title>練習なので、実際には作りません</Title>
          本番では、AI が1分ほどかけてレポートを作り直します。
          {info?.sample
            ? "ほかの人の意見から作られた、本物のレポートを見てみましょう。"
            : "意見が集まると、論点のページにレポートが並びます。"}
        </>
      );
      actions = nextButton(info?.sample ? "見てみる" : "次へ");
      break;
    case "illustration":
      body = (
        <>
          <Title>みんなの意見をまとめたイラスト要約です</Title>
          「すべて読む」や「拡大して見る」で、中身を読めます。
        </>
      );
      actions = nextButton();
      break;
    case "done":
      body = (
        <>
          <Title>体験はこれで終わりです！</Title>
          {info?.sample
            ? "いま見ているのは、本物の論点です。よかったら、あなたの意見も聞かせてください。"
            : "気になる論点を選んで、あなたの意見を聞かせてください。"}
          <span className="mt-1 block text-xs text-gray-500">
            この案内は、メニューの「体験」からいつでも見られます。
          </span>
        </>
      );
      actions = (
        <>
          <button
            type="button"
            className={SECONDARY}
            onClick={() => finish(returnTo ?? "/top")}
          >
            {returnTo ? "元のページに戻る" : "トップページへ"}
          </button>
          {info?.sample && nextButton("この論点を見る")}
        </>
      );
      break;
  }

  const { left, top } = placeBubble(target, size, view);
  const shade = "pointer-events-auto fixed bg-black/60";
  const free = step === "illustration"; // 長いので、暗い所からでもスクロールできるようにする
  const shadeStyle = { touchAction: free ? "pan-y" : "none" } as const;
  const t = target;

  return (
    <div className="fixed inset-0 z-[100] pointer-events-none">
      {t ? (
        <>
          <div
            className={`${shade} inset-x-0 top-0`}
            style={{ ...shadeStyle, height: Math.max(0, t.top) }}
          />
          <div
            className={`${shade} inset-x-0 bottom-0`}
            style={{ ...shadeStyle, top: t.top + t.height }}
          />
          <div
            className={`${shade} left-0`}
            style={{
              ...shadeStyle,
              top: t.top,
              height: t.height,
              width: Math.max(0, t.left),
            }}
          />
          <div
            className={`${shade} right-0`}
            style={{
              ...shadeStyle,
              top: t.top,
              height: t.height,
              left: t.left + t.width,
            }}
          />
          <div
            className="fixed rounded-lg ring-4 ring-blue-400"
            style={{
              left: t.left,
              top: t.top,
              width: t.width,
              height: t.height,
            }}
          />
        </>
      ) : (
        <div className={`${shade} inset-0`} style={shadeStyle} />
      )}
      <div
        ref={bubbleRef}
        className="pointer-events-auto fixed w-[calc(100vw-24px)] max-w-[380px]"
        style={{
          left,
          top,
          visibility: size.height ? "visible" : "hidden",
        }}
      >
        <GuideCard
          progress={STEP_NUMBERS[step]}
          onSkip={step === "done" ? undefined : () => finish()}
          actions={actions}
        >
          {body}
        </GuideCard>
      </div>
    </div>
  );
};

export const TutorialOverlay = () => {
  const { step } = useTutorial();
  if (!step) return null;
  return createPortal(<ActiveOverlay step={step} />, document.body);
};
