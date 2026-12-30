// [tahashika] はじめての人向けの体験：進み方と、吹き出しの置き場所（上流には無い追加）
export interface TutorialInfo {
  theme: { _id: string; title: string; description?: string; emoji?: string };
  questionId: string;
  sample: { themeId: string; questionId: string } | null; // お手本のレポートがある論点
}

export type TutorialStep =
  | "intro" // いどばたの説明
  | "theme" // テーマを選ぶ
  | "question" // 論点を選ぶ
  | "open" // チャットを開く（スマホだけ）
  | "hello" // あいさつを送る
  | "talk" // やりとりする
  | "reflect" // レポートに反映するボタン
  | "explain" // 押すと何が起きるか
  | "illustration" // イラスト要約
  | "done";

/** 画面に出す段階の番号 */
export const STEP_NUMBERS: Record<TutorialStep, number | null> = {
  intro: null, // 説明は、ページの数を点で示す
  theme: 1,
  question: 1,
  open: 2,
  hello: 2,
  talk: 2,
  reflect: 3,
  explain: 3,
  illustration: 4,
  done: null,
};
export const STEP_COUNT = 4;

/** 「次へ」を出すまでに、AI の返事をもらう回数 */
export const ENOUGH_REPLIES = 2;

export const questionPath = (themeId: string, questionId: string) =>
  `/themes/${themeId}/questions/${questionId}`;

function stepPath(step: TutorialStep, info: TutorialInfo): string | null {
  switch (step) {
    case "intro":
    case "theme":
      return "/top";
    case "question":
      return `/themes/${info.theme._id}`;
    case "illustration":
      return (
        info.sample && questionPath(info.sample.themeId, info.sample.questionId)
      );
    case "done":
      return null;
    default:
      return questionPath(info.theme._id, info.questionId);
  }
}

/** ページを移ったあとの段階。ブラウザの「戻る」にも合わせる。体験の外へ出たら null（終わり） */
export function stepAfterMove(
  step: TutorialStep,
  pathname: string,
  info: TutorialInfo
): TutorialStep | null {
  if (step === "done") return null;
  if (stepPath(step, info) === pathname) return step;
  const entries: TutorialStep[] = ["theme", "question", "open", "illustration"];
  return entries.find((s) => stepPath(s, info) === pathname) ?? null;
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const GAP = 14;
const MARGIN = 12;
const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(value, Math.max(min, max)));

/** 吹き出しの左上の位置。明るい所（target）を隠さない場所を、下・上・左・右の順に探す */
export function placeBubble(
  target: Box | null,
  bubble: { width: number; height: number },
  view: Box, // キーボードなどに隠れていない範囲
  preferTop = false // 対象に重ねるしかないとき、下ではなく上の端に置く
): { left: number; top: number } {
  const minX = view.left + MARGIN;
  const maxX = view.left + view.width - MARGIN - bubble.width;
  const minY = view.top + MARGIN;
  const maxY = view.top + view.height - MARGIN - bubble.height;
  if (!target) {
    return {
      left: clamp((minX + maxX) / 2, minX, maxX),
      top: clamp((minY + maxY) / 2, minY, maxY),
    };
  }
  const right = target.left + target.width;
  const bottom = target.top + target.height;
  const left = clamp(
    target.left + (target.width - bubble.width) / 2,
    minX,
    maxX
  );
  const middle = clamp(
    target.top + (target.height - bubble.height) / 2,
    minY,
    maxY
  );
  const below = bottom + GAP;
  const above = target.top - GAP - bubble.height;
  if (below >= minY && below <= maxY) return { left, top: below };
  if (above >= minY && above <= maxY) return { left, top: above };
  if (target.left - GAP - bubble.width >= minX) {
    return { left: target.left - GAP - bubble.width, top: middle };
  }
  if (right + GAP <= maxX) return { left: right + GAP, top: middle };
  // どこにも入らないときは、対象の端に重ねる
  return { left, top: preferTop ? minY : Math.max(minY, maxY) };
}

const SEEN_KEY = "idobataTutorialSeen";
/** 内容を大きく変えて、前に見た人にももう一度すすめたいときは、この数字を上げる */
const VERSION = "2";

/** 案内を見たか。old = 前の内容のときに見た */
export type TutorialSeen = "never" | "old" | "latest";

/** 保存できないブラウザでは、毎回出さないように「見た」とする */
export function getTutorialSeen(): TutorialSeen {
  try {
    const seen = localStorage.getItem(SEEN_KEY);
    if (seen === null) return "never";
    return seen === VERSION ? "latest" : "old";
  } catch {
    return "latest";
  }
}

export function markTutorialSeen(): void {
  try {
    localStorage.setItem(SEEN_KEY, VERSION);
  } catch {
    // 保存できなくても、画面はそのまま使える
  }
}
