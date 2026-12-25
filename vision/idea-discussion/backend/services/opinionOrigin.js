// [tahashika] 「寄せられた意見」への反応から始める対話。
// 反応の種類・表示文・保存する形（origin の type / id / reaction）は上流の開発版（issue #177）に合わせてある。
// 起点の意見は読むだけで、書き換えることはない。

import mongoose from "mongoose";
import Problem from "../models/Problem.js";
import Solution from "../models/Solution.js";

const MODELS = { problem: Problem, solution: Solution };

// 参加者の発言として保存する文。意見の文は含めない（参加者自身の意見として抽出されるのを防ぐ）。
// 画面の lib/tahashika/opinionReaction.ts と同じにする
export const REACTION_MESSAGES = {
  agree: "私もそう思う",
  differ: "自分の場合は少し違う",
};

const INSTRUCTIONS = {
  agree: `参加者は、この意見に「私もそう思う」と反応して対話を始めました。
- 反応への最初の応答では、意見を短く言い換えて示し、そう思った理由か、参加者自身が経験した具体的な場面を1つだけ尋ねてください`,
  differ: `参加者は、この意見に「自分の場合は少し違う」と反応して対話を始めました。
- 反応への最初の応答では、意見を短く言い換えて示し、参加者の場合はどこが違うのかを1つだけ尋ねてください
- 違う考えを歓迎し、元の意見に合わせるよう促さないでください`,
};

// リクエストの origin を検証し、起点の意見を取り出す。形が不正なら 400、見つからなければ 404 を持つ値を返す。
// 別のテーマの意見は、存在しないものとして扱う
export async function readOrigin(raw, themeId) {
  const { type, id, reaction } = raw ?? {};
  if (
    typeof type !== "string" ||
    !Object.hasOwn(MODELS, type) ||
    typeof reaction !== "string" ||
    !Object.hasOwn(REACTION_MESSAGES, reaction) ||
    typeof id !== "string" ||
    !mongoose.isObjectIdOrHexString(id)
  ) {
    return { status: 400, error: "反応の形式が正しくありません。" };
  }
  const opinion = await MODELS[type].findOne({ _id: id, themeId }).lean();
  if (!opinion) return { status: 404, error: "意見が見つかりません。" };
  // 後から意見の文が変わっても対話の文脈が変わらないよう、押した時点の文を残す
  return { origin: { type, id, reaction, statement: opinion.statement } };
}

// 直近の反応の起点。無ければ undefined
export const findActiveOrigin = (messages) =>
  messages.findLast((m) => m.role === "user" && m.origin)?.origin;

// チャットの AI に渡す文脈
export const buildOriginContext = ({ statement, reaction }) =>
  `「起点の意見」（他の参加者の意見）:
${statement}

${INSTRUCTIONS[reaction]}
- 起点の意見は他の参加者のものです。参加者自身が語った内容と混同しないでください
- 参加者が別の話題に移ったら、起点の意見にこだわらず、その話題に合わせてください`;

// 意見の抽出の AI に渡す注意書き。他の人の意見が、参加者の意見として重ねて登録されるのを防ぐ
export const buildExtractionNote = ({ statement, reaction }) =>
  `Opinion of ANOTHER participant that this user reacted to with 「${REACTION_MESSAGES[reaction]}」 (context only):
---
${statement}
---
Use it only to understand what the user is referring to. Do NOT extract it, or a paraphrase of it, as the user's own problem or solution. Extract only what the user adds in their own words. If the latest user message is mere agreement and adds nothing new, return empty arrays.
`;
