// [tahashika] 「寄せられた意見」への反応。種類と文は、サーバーの services/opinionOrigin.js と同じにする
export const REACTION_LABELS = {
  agree: "私もそう思う",
  differ: "自分の場合は少し違う",
} as const;

export type OpinionReaction = keyof typeof REACTION_LABELS;

export interface OpinionOrigin {
  type: "problem" | "solution";
  id: string;
  reaction: OpinionReaction;
}

export const originNotice = (text: string) =>
  `「${text}」という意見について話します。`;
