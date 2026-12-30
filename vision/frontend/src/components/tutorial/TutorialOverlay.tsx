// [tahashika] はじめての人向けの体験：いま触るところだけを明るくする暗幕と、案内の吹き出し（上流には無い追加）
// 明るい所のまわりを 4 枚の暗い板で囲む。板が触った操作を受け止めるので、ほかの場所は反応しない。
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { useScrollLock } from "../../hooks/useScrollLock";
import {
  ENOUGH_REPLIES,
  STEP_COUNT,
  STEP_NUMBERS,
  type TutorialStep,
  placeBubble,
} from "../../lib/tahashika/tutorial";
import { useTutorial } from "./TutorialContext";
import { INTRO_PAGES, IntroDots, TutorialIntro } from "./TutorialIntro";

const HELLO = "こんにちは";
const EXAMPLE = "休みの日は、つい家事や用事で終わってしまいます";
const STUCK_MS = 20 * 1000; // 返事や表示がこれだけ来なければ、先へ進むボタンを出す
const SHOW_MS = 800; // ページが変わったら、暗くする前に元の画面をそのまま見せる時間
export const GIVE_UP_MS = 4000; // 対象が出てこなくても、ここで暗くして案内を出す
const MOVE_MS = 350; // 同じページの中で、明るい所が次の場所へ移る時間
const TYPING_HEIGHT = 600; // 文字を打っていて、見える高さがこれより低ければ、吹き出しを小さくする
const BUBBLE_ROOM = 290; // 上の帯と吹き出しに要る、おおよその高さ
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

const findVisible = (name: string): HTMLElement | null => {
  const found = document.querySelectorAll<HTMLElement>(
    `[data-tutorial="${name}"]`
  );
  return [...found].find((el) => el.offsetWidth > 0) ?? null;
};

/** 「すべて読む」で広げたイラスト */
const findOpenIllustration = () => {
  const card = findVisible("illustration-card");
  return card?.dataset.expanded === "true" ? card : null;
};

/** イラストだけを明るくするか。広げたときと、ボタンの列まで入れると画面に収まらないとき */
const findIllustrationOnly = () => {
  const whole = findVisible("illustration")?.offsetHeight ?? 0;
  return whole + BUBBLE_ROOM > getView().height
    ? findVisible("illustration-card")
    : findOpenIllustration();
};

const findTarget = (step: TutorialStep) => {
  const only = step === "illustration" && findIllustrationOnly();
  if (only) return only;
  const name = TARGETS[step];
  return name ? findVisible(name) : null;
};

const toBox = (el: HTMLElement | null, ring = 0): Box | null => {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return {
    left: r.left - ring,
    top: r.top - ring,
    width: r.width + ring * 2,
    height: r.height + ring * 2,
  };
};

/** トップページの中身が表示されたか（読み込み中は false） */
export const isTopReady = () =>
  !!document.querySelector("[data-tutorial-ready]");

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

/** 広げたイラストを、room の高さに収める。長い分は、枠の中だけをスクロールして読む */
const FRAME_HEIGHT = "--tutorial-frame";
const MIN_FRAME = 200;
const fitIllustration = (card: HTMLElement, room: number) => {
  const frame = card.querySelector("iframe");
  if (!frame) return;
  const around = card.offsetHeight - frame.offsetHeight;
  const height = `${Math.max(MIN_FRAME, Math.floor(room - around))}px`;
  if (card.style.getPropertyValue(FRAME_HEIGHT) !== height) {
    card.style.setProperty(FRAME_HEIGHT, height);
  }
};

/** 明るい所を、前の場所から次の場所へ滑らかに移す */
const between = (from: Box, to: Box, progress: number): Box => {
  const p = 1 - (1 - progress) ** 3;
  const mix = (a: number, b: number) => a + (b - a) * p;
  return {
    left: mix(from.left, to.left),
    top: mix(from.top, to.top),
    width: mix(from.width, to.width),
    height: mix(from.height, to.height),
  };
};

/** 対象と画面の位置を、毎フレーム追いかける */
function useTracking(
  step: TutorialStep,
  startDark: boolean,
  bubbleRef: RefObject<HTMLDivElement | null>
) {
  const { pathname } = useLocation();
  const [state, setState] = useState<{
    target: Box | null;
    view: Box;
    typing: boolean; // キーボードが出て、画面が狭くなっているか
    paused: boolean;
    dimmedPath: string | null; // 暗くし終えたページ。ページが変わると、また元の画面から始まる
  }>(() => ({
    target: null,
    view: getView(),
    typing: false,
    paused: false,
    dimmedPath: startDark ? pathname : null,
  }));
  const [opened, setOpened] = useState(false); // イラストを広げているか
  const shown = useRef(state);
  shown.current = state;

  useEffect(() => {
    let frame = 0;
    let foundAt: number | null = null;
    const startedAt = performance.now();
    const before = shown.current;
    let dimmed = before.dimmedPath === pathname;
    const from = dimmed ? before.target : null;

    const update = () => {
      frame = requestAnimationFrame(update);
      const now = performance.now();
      const el = findTarget(step);
      const view = getView();
      if (!dimmed) {
        if (el || (step === "intro" && isTopReady())) foundAt ??= now;
        if (
          (foundAt !== null && now - foundAt > SHOW_MS) ||
          now - startedAt > GIVE_UP_MS
        ) {
          dimmed = true;
        }
      }
      const card = step === "illustration" ? findOpenIllustration() : null;
      setOpened(!!card);
      if (el && dimmed && SCROLL_TO.includes(step)) {
        // 上の帯と吹き出しの間に、対象を置く
        const header = document.querySelector("header")?.offsetHeight ?? 0;
        const start = header + RING * 2;
        const end = view.height - (bubbleRef.current?.offsetHeight ?? 0) - 40;
        if (card) fitIllustration(card, end - start);
        const { top, height } = el.getBoundingClientRect();
        const third = start + (view.height - start - height) / 3;
        const gap = top - Math.max(start, Math.min(third, end - height));
        // 残りの距離の一部ずつ動かして、滑らかに止める
        if (Math.abs(gap) > 2) {
          const move = Math.sign(gap) * Math.max(1, Math.abs(gap) * 0.12);
          window.scrollBy({ top: move, behavior: "instant" });
        }
      }
      let target = toBox(el, RING);
      const typing =
        view.height < TYPING_HEIGHT &&
        // 返事を待つ間は入力欄が使えず、選択が外れる。キーボードで狭いままなら、小さい形を保つ
        (document.activeElement instanceof HTMLTextAreaElement ||
          view.height < window.innerHeight * 0.8);
      if (target && from && now - startedAt < MOVE_MS) {
        target = between(from, target, (now - startedAt) / MOVE_MS);
      }
      // イラストを大きく開いている間は、案内を隠す
      const paused = !!document.querySelector("[data-tutorial-pause]");
      const dimmedPath = dimmed ? pathname : null;
      setState((prev) =>
        same(prev.target, target) &&
        prev.typing === typing &&
        same(prev.view, view) &&
        prev.paused === paused &&
        prev.dimmedPath === dimmedPath
          ? prev
          : { target, view, typing, paused, dimmedPath }
      );
    };
    update();
    return () => {
      cancelAnimationFrame(frame);
      // 途中で閉じたイラストにも残っているので、付けた所をすべて戻す
      const fitted = document.querySelectorAll<HTMLElement>(
        `[style*="${FRAME_HEIGHT}"]`
      );
      for (const card of fitted) card.style.removeProperty(FRAME_HEIGHT);
    };
  }, [step, pathname, bubbleRef]);

  return { ...state, dimmed: state.dimmedPath === pathname, opened };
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
  small = false,
  wide = false,
}: {
  children: ReactNode;
  actions?: ReactNode;
  progress?: ReactNode;
  onSkip?: () => void;
  small?: boolean; // 文字を打っている間の、1 行だけの形
  wide?: boolean; // ロゴを付けず、幅いっぱいに見せる形（絵や図のある説明）
}) => (
  // aria-live を付けた要素は、チャット（モーダル）が開いている間も読み上げの対象に残る。ボタンも含めるため、一番外に付ける
  <div
    className={`rounded-2xl bg-white text-left shadow-xl ${
      small ? "flex items-center gap-2 px-3 py-1.5" : "p-3"
    }`}
    role="note"
    aria-live="polite"
  >
    <div className={small ? "flex flex-1 items-center gap-2" : "flex gap-3"}>
      {!wide && (
        <img
          src="/images/idobata-logo.svg"
          alt=""
          className={`flex-shrink-0 ${small ? "h-6 w-6" : "h-10 w-10"}`}
        />
      )}
      <div className="min-w-0 flex-1 text-sm leading-relaxed text-gray-800">
        {children}
      </div>
    </div>
    <div
      className={
        small
          ? "flex flex-shrink-0 items-center gap-2"
          : "mt-2 flex flex-wrap items-center justify-end gap-2"
      }
    >
      {!small && progress}
      {onSkip && !small && (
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
  const { info, replies, returnTo, startDark, next, finish, fillDraft } =
    useTutorial();
  const bubbleRef = useRef<HTMLDivElement>(null);
  const { target, view, typing, paused, dimmed, opened } = useTracking(
    step,
    startDark,
    bubbleRef
  );
  const [page, setPage] = useState(0); // 最初の説明の、何枚目か
  // 画面が低いときは、説明のカードの中をスクロールして読む
  useScrollLock(!paused, () =>
    step === "intro" ? bubbleRef.current : findTarget(step)
  );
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
  let brief: string | null = null; // 文字を打っている間に出す、短い言い方
  let actions: ReactNode = stuck && nextButton("先へ進む");
  switch (step) {
    case "intro":
      body = <TutorialIntro page={page} />;
      actions = (
        <>
          {page > 0 && (
            <button
              type="button"
              className={SECONDARY}
              onClick={() => setPage(page - 1)}
            >
              戻る
            </button>
          )}
          {page < INTRO_PAGES - 1 ? (
            <button
              type="button"
              className={PRIMARY}
              onClick={() => setPage(page + 1)}
            >
              次へ
            </button>
          ) : (
            nextButton("触ってみる")
          )}
        </>
      );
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
      brief = "「こんにちは」と送ってみましょう";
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
        brief = "AI の返事を待っています…";
      } else if (replies < ENOUGH_REPLIES) {
        brief = "続けて話してみましょう";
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
        brief = "その調子です！";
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
          {opened
            ? "イラストを上下に動かすと、続きを読めます。"
            : "「すべて読む」を押すと、中身を読めます。"}
        </>
      );
      actions = nextButton();
      break;
    case "done":
      body = (
        <>
          <Title>チュートリアルはこれで終わりです！</Title>
          {info?.sample
            ? "いま見ているのは、本物の論点です。よかったら、あなたの意見も聞かせてください。"
            : "気になる論点を選んで、あなたの意見を聞かせてください。"}
          <span className="mt-2 block rounded-lg bg-blue-50 px-3 py-2">
            再度チュートリアルを受けたい場合は、右上のメニューから「チュートリアル」を選択してください。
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

  const { left, top } = placeBubble(
    target,
    size,
    view,
    step === "talk" // 下には入力欄がある
  );
  const small = typing && !!brief;
  const shade = "pointer-events-auto fixed bg-black/60";
  const shadeStyle = { touchAction: "none" } as const;
  const t = target;

  return (
    <div className="fixed inset-0 z-[100] pointer-events-none">
      {/* 透明な間も、板は触った操作を受け止める */}
      <div
        className={
          dimmed ? "opacity-100 transition-opacity duration-1000" : "opacity-0"
        }
      >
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
      </div>
      <div
        ref={bubbleRef}
        className={`fixed w-[calc(100vw-24px)] ${
          step === "intro"
            ? "max-h-[calc(100dvh-24px)] max-w-[460px] overflow-y-auto rounded-2xl"
            : "max-w-[380px]"
        } ${
          dimmed
            ? "pointer-events-auto opacity-100 transition-opacity delay-500 duration-500"
            : "opacity-0"
        }`}
        style={{
          left,
          top,
          visibility: size.height ? "visible" : "hidden",
        }}
      >
        <GuideCard
          progress={
            step === "intro" ? (
              <IntroDots page={page} />
            ) : (
              STEP_NUMBERS[step] && (
                <span className="mr-auto text-xs text-gray-500">
                  {STEP_NUMBERS[step]} / {STEP_COUNT}
                </span>
              )
            )
          }
          wide={step === "intro"}
          onSkip={step === "done" ? undefined : () => finish()}
          actions={actions}
          small={small}
        >
          {small ? <strong>{brief}</strong> : body}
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
