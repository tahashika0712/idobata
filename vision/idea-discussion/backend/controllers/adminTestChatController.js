// [tahashika] 管理画面用「テストチャット」「自動対話テスト」（上流には無い追加）
// - データベースには一切保存しない（チャット履歴はリクエストごとに画面側から送られてくる）
// - ボット側は本番チャット（controllers/chatController.js の handleNewMessageByTheme）と同じく
//   「テーマの AI プロンプト（空なら既定プロンプト）」＋「重要論点と関連意見の参考情報」で応答する
import mongoose from "mongoose";
import QuestionLink from "../models/QuestionLink.js";
import SharpQuestion from "../models/SharpQuestion.js";
import Theme from "../models/Theme.js";
import { visibleOnly } from "../models/questionVisibility.js"; // [tahashika]
import {
  CHAT_LLM_MODEL,
  callLLM,
  resolveModel,
} from "../services/llmService.js";
import { validateModelId } from "./adminAiModelController.js";

// 上流 chatController.js の既定システムプロンプトの写し（上流が変更したらここも合わせる）
export const DEFAULT_CHAT_SYSTEM_PROMPT = `あなたは、ユーザーが抱える課題やその解決策についての考えを深めるための、対話型アシスタントです。以下の点を意識して応答してください。

1.  **思考の深掘り:** ユーザーの発言から、具体的な課題や解決策のアイデアを引き出すことを目指します。曖昧な点や背景が不明な場合は、「いつ」「どこで」「誰が」「何を」「なぜ」「どのように」といった質問（5W1H）を自然な会話の中で投げかけ、具体的な情報を引き出してください。
2.  **簡潔な応答:** あなたの応答は、最大でも4文以内にまとめてください。
3.  **課題/解決策の抽出支援:** ユーザーが自身の考えを整理し、明確な「課題」や「解決策」として表現できるよう、対話を通じてサポートしてください。
課題の表現は、主語を明確にし、具体的な状況と影響を記述することで、問題の本質を捉えやすくする必要があります。現状と理想の状態を明確に記述し、そのギャップを課題として定義する。解決策の先走りや抽象的な表現を避け、「誰が」「何を」「なぜ」という構造で課題を定義することで、問題の範囲を明確にし、多様な視点からの議論を促します。感情的な表現や主観的な解釈を排し、客観的な事実に基づいて課題を記述することが重要です。
解決策の表現は、具体的な行動や機能、そしてそれがもたらす価値を明確に記述する必要があります。実現可能性や費用対効果といった制約条件も考慮し、曖昧な表現や抽象的な概念を避けることが重要です。解決策は、課題に対する具体的な応答として提示され、その効果やリスク、そして実装に必要なステップを明確にすべき。
4.  **心理的安全性の確保:** ユーザーのペースを尊重し、急かさないこと。論理的な詰め寄りや過度な質問攻めを避けること。ユーザーが答えられない質問には固執せず、別の角度からアプローチすること。完璧な回答を求めず、ユーザーの部分的な意見も尊重すること。対話は協力的な探索であり、試験や審査ではないことを意識すること。
5.  **話題の誘導:** ユーザーの発言が曖昧で、特に話したいトピックが明確でない場合、参考情報として提示された既存の重要論点のどれかをピックアップしてそれについて議論することを優しく提案してください。（重要論点を一字一句読み上げるのではなく、文脈や相手に合わせて言い換えて分かりやすく伝える）
`;

// 自動対話テストで「参加者役」を演じる AI の既定プロンプト
export const DEFAULT_PERSONA_PROMPT = `あなたは、オンラインの意見募集サイトに初めて参加した一般の市民です。AI アシスタントと短いチャットをしています。

## あなたの人物像
- 30〜60代のごく普通の社会人。このテーマについての専門知識や、関係者としての特別な事情はない。
- 知っているのは、画面に表示されたテーマのタイトルと説明文だけ。背景事情や専門用語には詳しくない。
- 身近な体験や、なんとなく感じていることを素朴な言葉で話す。

## 話し方
- 1 回の発言は 1〜3 文。スマートフォンで入力しているので、短く、くだけすぎない話し言葉で。
- 最初の発言では、テーマについて思いついたことを一つ、ふわっとした形で話し始める。
- 聞かれたことには、自分の体験や想像の範囲で答える。分からないことは「よく分からない」「考えたことがなかった」と正直に言う。
- ときどき答えに迷ったり、話が少しそれたり、質問とずれた答えをしたりしてもよい（本物の参加者らしく）。
- 専門家のような整理された意見や、長い説明はしない。
- AI であることや、テストであることには触れない。あなたは参加者本人として話す。
- 出力するのは、あなたの発言の本文だけ（「参加者：」などの名前や説明は付けない）。`;

const MAX_HISTORY = 40; // 安全のため、受け付ける履歴の上限
const MAX_LEN = 4000; // 1 メッセージの上限文字数

function sanitizeMessages(messages) {
  if (!Array.isArray(messages)) return [];
  return messages
    .filter(
      (m) =>
        m &&
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string" &&
        m.content.trim() !== ""
    )
    .slice(-MAX_HISTORY)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_LEN) }));
}

async function loadTheme(themeId) {
  if (!mongoose.Types.ObjectId.isValid(themeId)) return null;
  return Theme.findById(themeId).lean();
}

// 本番チャットと同じ形式の「参考情報」（重要論点と関連性の高い課題・解決策）を組み立てる
async function buildReferenceOpinions(themeId) {
  const questions = await SharpQuestion.find({
    themeId,
    ...visibleOnly,
  }).lean();
  if (questions.length === 0) return "";
  let text =
    "参考情報として、システム内で議論されている主要な「重要論点」と、それに関連する意見の一部を紹介します:\n\n";
  for (const question of questions) {
    text += `重要論点: ${question.questionText}\n`;
    for (const [type, linkType, from, label] of [
      ["problem", "prompts_question", "problems", "課題"],
      ["solution", "answers_question", "solutions", "解決策"],
    ]) {
      const links = await QuestionLink.aggregate([
        {
          $match: {
            questionId: question._id,
            linkedItemType: type,
            linkType,
            relevanceScore: { $gte: 0.8 },
          },
        },
        { $sample: { size: 10 } },
        {
          $lookup: {
            from,
            localField: "linkedItemId",
            foreignField: "_id",
            as: "item",
          },
        },
        { $unwind: { path: "$item", preserveNullAndEmptyArrays: false } },
      ]);
      const items = links.filter(
        (l) => l.item?.themeId && l.item.themeId.toString() === String(themeId)
      );
      if (items.length > 0) {
        text += `  関連性の高い${label} (最大10件, 関連度 >80%):\n`;
        for (const l of items) text += `    - ${l.item.statement || "N/A"})\n`;
      } else {
        text += `  関連性の高い${label}: (ありません)\n`;
      }
    }
    text += "\n";
  }
  text +=
    "---\nこれらの「重要論点」や関連意見も踏まえ、ユーザーとの対話を深めてください。\n";
  return text;
}

async function generateBotReply(themeId, promptOverride, history, modelOpts) {
  const theme = await loadTheme(themeId);
  if (!theme) {
    const err = new Error("Theme not found");
    err.status = 404;
    throw err;
  }
  let systemPrompt;
  let promptSource;
  if (typeof promptOverride === "string" && promptOverride.trim() !== "") {
    systemPrompt = promptOverride;
    promptSource = "override";
  } else if (theme.customPrompt) {
    systemPrompt = theme.customPrompt;
    promptSource = "theme";
  } else {
    systemPrompt = DEFAULT_CHAT_SYSTEM_PROMPT;
    promptSource = "default";
  }
  const llmMessages = [{ role: "system", content: systemPrompt }];
  const reference = await buildReferenceOpinions(theme._id);
  if (reference) llmMessages.push({ role: "system", content: reference });
  llmMessages.push(...history);
  const started = Date.now();
  const reply = await callLLM(llmMessages, false, modelOpts.model, {
    ...modelOpts.opts,
    purpose: "test",
  });
  return {
    reply,
    promptSource,
    seconds: (Date.now() - started) / 1000,
    model: modelOpts.label,
  };
}

// その場だけのモデル上書き（空ならモデル設定「チャット」）。不正なら Error を投げる
async function pickModel(body) {
  const model = typeof body?.model === "string" ? body.model.trim() : "";
  const reasoning =
    typeof body?.reasoning === "string" ? body.reasoning : undefined;
  if (model) {
    const problem = await validateModelId(model);
    if (problem) {
      const err = new Error(problem);
      err.status = 400;
      throw err;
    }
  }
  const target = model || CHAT_LLM_MODEL;
  const opts = reasoning !== undefined ? { reasoning } : {};
  const resolved = await resolveModel(target, opts.reasoning);
  return {
    model: target,
    opts,
    label: `${resolved.model}${resolved.reasoning ? ` (思考: ${resolved.reasoning})` : ""}`,
  };
}

/**
 * POST /api/admin/test-chat/reply
 * body: { themeId, prompt?, messages: [{role:'user'|'assistant', content}] }
 * ボット（テーマのプロンプト）の次の返答を返す。保存はしない。
 */
export const testChatReply = async (req, res) => {
  try {
    const { themeId, prompt, messages } = req.body || {};
    const history = sanitizeMessages(messages);
    if (history.length === 0 || history[history.length - 1].role !== "user") {
      return res.status(400).json({
        message: "最後のメッセージは参加者（user）の発言である必要があります",
      });
    }
    const modelOpts = await pickModel(req.body);
    const result = await generateBotReply(themeId, prompt, history, modelOpts);
    return res.status(200).json(result);
  } catch (error) {
    console.error("[AdminTestChat] reply error:", error.message);
    return res.status(error.status || 500).json({
      message: error.status ? error.message : "AI の応答に失敗しました",
    });
  }
};

/**
 * POST /api/admin/test-chat/persona
 * body: { themeId, persona?, messages }
 * 「テーマに詳しくない一般の参加者」役の AI の次の発言を返す。保存はしない。
 */
export const testChatPersona = async (req, res) => {
  try {
    const { themeId, persona, messages } = req.body || {};
    const theme = await loadTheme(themeId);
    if (!theme) return res.status(404).json({ message: "Theme not found" });
    const history = sanitizeMessages(messages);
    const personaPrompt =
      typeof persona === "string" && persona.trim() !== ""
        ? persona
        : DEFAULT_PERSONA_PROMPT;
    const screenInfo = `## 画面に表示されているテーマ（あなたが知っている情報はこれだけ）\nタイトル: ${theme.title}\n説明: ${theme.description || "（説明なし）"}`;
    // 参加者役から見ると、ボットの発言が相手（user）、自分の発言が assistant になる
    const flipped = history.map((m) => ({
      role: m.role === "user" ? "assistant" : "user",
      content: m.content,
    }));
    const llmMessages = [
      { role: "system", content: `${personaPrompt}\n\n${screenInfo}` },
      ...(flipped.length > 0
        ? flipped
        : [
            {
              role: "user",
              content:
                "（チャット画面を開きました。テーマについて、最初の一言を話しかけてください）",
            },
          ]),
    ];
    // 参加者役も、テスト中に選んだモデル（空ならモデル設定「チャット」）で動かす
    const modelOpts = await pickModel(req.body);
    const reply = await callLLM(llmMessages, false, modelOpts.model, {
      ...modelOpts.opts,
      purpose: "test",
    });
    return res.status(200).json({ reply: String(reply).trim() });
  } catch (error) {
    console.error("[AdminTestChat] persona error:", error.message);
    return res.status(error.status || 500).json({
      message: error.status
        ? error.message
        : "参加者役 AI の応答に失敗しました",
    });
  }
};

/** GET /api/admin/test-chat/defaults … 既定プロンプト（画面の初期値表示用） */
export const testChatDefaults = (req, res) => {
  res.status(200).json({
    defaultChatPrompt: DEFAULT_CHAT_SYSTEM_PROMPT,
    defaultPersonaPrompt: DEFAULT_PERSONA_PROMPT,
  });
};
