// [tahashika] はじめての人向けの体験の進み具合を持つ（上流には無い追加）
import {
  type FC,
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  type TutorialInfo,
  type TutorialStep,
  markTutorialSeen,
  questionPath,
  stepAfterMove,
} from "../../lib/tahashika/tutorial";
import { apiClient } from "../../services/api/apiClient";

/** チャット欄などから知らせる出来事 */
export type TutorialEvent = "chat-open" | "sent" | "reply" | "reflect";

interface TutorialContextType {
  step: TutorialStep | null; // null = 体験していない
  info: TutorialInfo | null;
  replies: number; // あいさつを送ってから届いた返事の数
  draft: { text: string } | null; // チャットの入力欄に入れる例文
  returnTo: string | null; // 体験を始めたページ（トップページ以外から始めたとき）
  startDark: boolean; // 始めたとき、最初の案内ですでに暗くなっていたか
  start: (dark: boolean) => Promise<boolean>; // 始められなければ false
  next: () => void;
  finish: (to?: string) => void;
  notify: (event: TutorialEvent) => void;
  fillDraft: (text: string | null) => void; // null = 入れ終わった
}

const nothing = () => {};
const TutorialContext = createContext<TutorialContextType>({
  step: null,
  info: null,
  replies: 0,
  draft: null,
  returnTo: null,
  startDark: false,
  start: async () => false,
  next: nothing,
  finish: nothing,
  notify: nothing,
  fillDraft: nothing,
});

export const useTutorial = () => useContext(TutorialContext);

export const TutorialProvider: FC<{ children: ReactNode }> = ({ children }) => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [step, setStep] = useState<TutorialStep | null>(null);
  const [info, setInfo] = useState<TutorialInfo | null>(null);
  const [replies, setReplies] = useState(0);
  const [draft, setDraft] = useState<{ text: string } | null>(null);
  const [returnTo, setReturnTo] = useState<string | null>(null);
  const [startDark, setStartDark] = useState(false);

  const start = useCallback(
    async (dark: boolean) => {
      const result = await apiClient.getTutorial();
      if (!result.isOk()) return false;
      markTutorialSeen();
      setInfo(result.value);
      setReplies(0);
      setDraft(null);
      setReturnTo(pathname === "/top" ? null : pathname);
      setStartDark(dark);
      setStep("intro");
      if (pathname !== "/top") navigate("/top");
      return true;
    },
    [pathname, navigate]
  );

  const finish = useCallback(
    (to?: string) => {
      setStep(null);
      setDraft(null);
      if (to) navigate(to);
    },
    [navigate]
  );

  // カードを押したときや「戻る」で、ページが変わったら段階を合わせる。
  // ページが変わったときだけ見る（自分で移るときは、先に段階を進めてある）
  const latest = useRef({ step, info });
  latest.current = { step, info };
  useEffect(() => {
    const now = latest.current;
    if (!now.step || !now.info) return;
    const moved = stepAfterMove(now.step, pathname, now.info);
    if (moved === now.step) return;
    setReplies(0);
    setStep(moved);
  }, [pathname]);

  const next = useCallback(() => {
    if (!info) return;
    const go = (to: TutorialStep, path?: string) => {
      setStep(to);
      if (path) navigate(path);
    };
    switch (step) {
      case "intro":
        return go("theme");
      case "theme":
        return go("question", `/themes/${info.theme._id}`);
      case "question":
        return go("open", questionPath(info.theme._id, info.questionId));
      case "open":
        return go("explain"); // チャットを開けないと、ボタンも見せられない
      case "hello":
      case "talk":
        return go("reflect");
      case "reflect":
        return go("explain");
      case "explain":
        return info.sample
          ? go(
              "illustration",
              questionPath(info.sample.themeId, info.sample.questionId)
            )
          : go("done");
      case "illustration":
        return go("done");
      default:
        return finish();
    }
  }, [step, info, navigate, finish]);

  const notify = useCallback(
    (event: TutorialEvent) => {
      if (event === "chat-open" && step === "open") setStep("hello");
      if (event === "sent" && step === "hello") {
        setReplies(0);
        setStep("talk");
      }
      if (event === "reply" && step === "talk") setReplies((n) => n + 1);
      if (event === "reflect" && step === "reflect") setStep("explain");
    },
    [step]
  );

  const fillDraft = useCallback(
    (text: string | null) => setDraft(text === null ? null : { text }),
    []
  );

  const value = useMemo(
    () => ({
      step,
      info,
      replies,
      draft,
      returnTo,
      startDark,
      start,
      next,
      finish,
      notify,
      fillDraft,
    }),
    [
      step,
      info,
      replies,
      draft,
      returnTo,
      startDark,
      start,
      next,
      finish,
      notify,
      fillDraft,
    ]
  );
  return (
    <TutorialContext.Provider value={value}>
      {children}
    </TutorialContext.Provider>
  );
};
