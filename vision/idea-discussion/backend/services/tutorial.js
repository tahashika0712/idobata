// [tahashika] はじめての人向けの体験（上流には無い追加）
// 練習用のテーマと論点を 1 つずつ持つ。非公開なので、一覧・件数・累計には出ない。
// 練習の会話からは意見を取り出さず、レポートも作らない（費用は、チャットの返事の分だけ）。
import QuestionVisualReport from "../models/QuestionVisualReport.js";
import SharpQuestion from "../models/SharpQuestion.js";
import Theme from "../models/Theme.js";
import { visibleOnly } from "../models/questionVisibility.js";

// どの環境でも同じ ID にする。deploy/tahashika/stats/parse.js（練習の発言を数えない）と揃えること
export const TUTORIAL_THEME_ID = "7475746f7269616c00000001";
export const TUTORIAL_QUESTION_ID = "7475746f7269616c00000002";

export const isTutorialTheme = (themeId) =>
  String(themeId) === TUTORIAL_THEME_ID;

const THEME = {
  title: "【練習用】理想の休日の過ごし方は？",
  description:
    "使い方を体験するための、練習用のテーマです。ここで話した内容は、レポートや集計には入りません。",
  emoji: "🏖️",
  slug: "tutorial",
  isActive: false,
  customPrompt: `あなたは、市民の意見を集めるサイト「いどばた」で、はじめて使う人の練習相手をするアシスタントです。話題は「理想の休日の過ごし方」です。
- 返事は2文以内、全体で80字程度にしてください。箇条書きや太字などの記号は使わないでください。
- 相手の言葉を短く受け止めてから、答えやすい質問を1つだけしてください。答えの例を並べて誘導しないでください。
- あいさつだけのときは、あいさつを返して、休みの日にしたいことや、休日の困りごとを聞いてください。
- 名前、住所、連絡先などの個人情報は聞かないでください。`,
};
const QUESTION = {
  questionText:
    "どうすれば、忙しい毎日の中でも、自分らしい休日を過ごせるだろうか？",
  tagLine: "休日をもっと楽しむには",
  emoji: "☕",
};

/** 無ければ作る。すでにあれば、管理画面で直した内容を残す */
const ensure = (Model, _id, values) =>
  Model.findOneAndUpdate(
    { _id },
    { $setOnInsert: values },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
  ).lean();

/** お手本に見せる論点。公開中のテーマで、イラスト要約があるもののうち、一番多くの意見から作られたもの */
async function findSample() {
  const themeIds = await Theme.distinct("_id", { isActive: true });
  const questions = await SharpQuestion.find({
    themeId: { $in: themeIds },
    ...visibleOnly,
  })
    .select("themeId")
    .lean();
  const reports = await QuestionVisualReport.find({
    questionId: { $in: questions.map((q) => q._id) },
  })
    .sort({ version: -1 })
    .select("questionId sourceProblemIds sourceSolutionIds")
    .lean();

  const latest = new Map();
  for (const r of reports) {
    const id = String(r.questionId);
    if (!latest.has(id)) {
      latest.set(
        id,
        (r.sourceProblemIds?.length ?? 0) + (r.sourceSolutionIds?.length ?? 0)
      );
    }
  }
  const [best] = questions
    .filter((q) => latest.has(String(q._id)))
    .sort((a, b) => latest.get(String(b._id)) - latest.get(String(a._id)));
  return best ? { themeId: best.themeId, questionId: best._id } : null;
}

export async function getTutorial() {
  const theme = await ensure(Theme, TUTORIAL_THEME_ID, THEME);
  await ensure(SharpQuestion, TUTORIAL_QUESTION_ID, {
    ...QUESTION,
    themeId: theme._id,
  });
  return {
    theme: {
      _id: theme._id,
      title: theme.title,
      description: theme.description,
      emoji: theme.emoji,
    },
    questionId: TUTORIAL_QUESTION_ID,
    sample: await findSample(),
  };
}
