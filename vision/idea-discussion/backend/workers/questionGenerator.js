import Problem from "../models/Problem.js";
import SharpQuestion from "../models/SharpQuestion.js";
import { visibleOnly } from "../models/questionVisibility.js"; // [tahashika]
import { PRO_LLM_MODEL, callLLM } from "../services/llmService.js";
import { EMOJI_RULES, readEmoji } from "../services/opinionEmoji.js"; // [tahashika]
import { linkQuestionToAllItems } from "./linkingWorker.js"; // Import the linking function

async function generateSharpQuestions(themeId) {
  console.log(
    `[QuestionGenerator] Starting sharp question generation for theme ${themeId}...`
  );
  try {
    // 1. Fetch all problem statements for this theme
    const problems = await Problem.find({ themeId }, "statement").lean();
    if (!problems || problems.length === 0) {
      console.log(
        `[QuestionGenerator] No problems found for theme ${themeId} to generate questions from.`
      );
      throw new Error("課題がまだ無いため、論点を作れません");
    }
    const problemStatements = problems.map((p) => p.statement);
    console.log(
      `[QuestionGenerator] Found ${problemStatements.length} problem statements for theme ${themeId}.`
    );

    // 2. Prepare prompt for LLM
    const messages = [
      {
        role: "system",
        content: `You are an AI assistant specialized in synthesizing problem statements into insightful "How Might We..." (HMW) questions based on Design Thinking principles. Your goal is to generate concise, actionable, and thought-provoking questions that capture the essence of the underlying challenges presented in the input problem statements. Consolidate similar problems into broader HMW questions where appropriate.

For question 1-3, focus exclusively on describing both the current state ("現状はこう") and the desired state ("それをこうしたい") with high detail. Do NOT suggest or imply any specific means, methods, or solutions in the questions. The questions should keep the problem space open for creative solutions rather than narrowing the range of possible answers.
For question 4-6, focus on questions in the format 「現状は○○だが、それが○○になるの望ましいだろうか？」. This format is intended to question the validity or desirability of the potential future state itself, especially for points where consensus on the ideal might be lacking.

Generate all questions in Japanese language.
All generated text ("question", "tagLine", "tags") should use language easily understandable by those who has completed compulsory education in Japan.
Respond ONLY with a JSON object containing a single key: "questions".
The value of "questions" should be an array of objects. Each object in the array must contain the following keys:
1. "question": A string containing the generated question in Japanese (50-100 characters).
2. "tagLine": A string about 20 characters providing a catchy & easy-to-understand summary of the question.
3. "tags": An array of 2 strings, each being a short, simple word (2-7 characters) representing categories for the question.
4. "emoji": A single emoji that represents the question. Use a different emoji for each question.

${EMOJI_RULES}

Generate 6 question objects in total within the "questions" array.
`,
      },
      {
        role: "user",
        content: `Based on the following problem statements, please generate relevant questions in Japanese using the format "How Might We...":\n\n${problemStatements.join("\n- ")}\n\nFor each question, clearly describe both the current state ("現状はこう") and the desired state ("それをこうしたい") with high detail. Focus exclusively on describing these states without suggesting any specific means, methods, or solutions that could narrow the range of possible answers.\n\nPlease provide the output as a JSON object containing a "questions" array, where each element is an object with "question", "tagLine", "tags", and "emoji" keys.`,
      },
    ];

    // 3. Call LLM
    console.log("[QuestionGenerator] Calling LLM to generate questions...");
    const llmResponse = await callLLM(messages, true, PRO_LLM_MODEL, {
      purpose: "questions", // [tahashika] 費用の記録用
    }); // Request JSON output with specific model

    if (
      !llmResponse ||
      !Array.isArray(llmResponse.questions) ||
      llmResponse.questions.length === 0
    ) {
      console.error(
        "[QuestionGenerator] Failed to get valid questions array from LLM response:",
        llmResponse
      );
      throw new Error("AI の返事から論点を読み取れませんでした");
    }

    const generatedQuestionObjects = llmResponse.questions;
    console.log(
      `[QuestionGenerator] LLM generated ${generatedQuestionObjects.length} question objects.`
    );

    // 4. [tahashika] 保存して、表示中の論点と入れ替える（上流は足すだけなので、作り直すと似た論点が並ぶ）
    return await replaceQuestions(themeId, generatedQuestionObjects);
  } catch (error) {
    console.error(
      "[QuestionGenerator] Error during sharp question generation:",
      error
    );
    throw error; // [tahashika] 失敗を管理画面に伝える
  }
}

/**
 * [tahashika] 新しい論点を非表示のまま全部保存し、そろってから表示を切り替える。
 * 途中で失敗したら新しい論点を消し、今の論点をそのまま残す。前の論点は消さずに非表示にする。
 * @returns {{ created: number, hidden: number }} 表示した論点の数と、非表示にした論点の数
 */
async function replaceQuestions(themeId, questionObjects) {
  const now = new Date();
  const drafts = new Map(); // 同じ文は 1 つにまとめる
  for (const q of questionObjects) {
    if (typeof q?.question !== "string" || !q.question.trim()) {
      console.warn("[QuestionGenerator] Skipping invalid question object:", q);
      continue;
    }
    drafts.set(q.question.trim(), q);
  }
  if (drafts.size === 0) throw new Error("論点を 1 つも作れませんでした");

  const shownIds = [];
  const insertedIds = [];
  try {
    for (const [questionText, q] of drafts) {
      const existing = await SharpQuestion.findOne({ questionText, themeId });
      if (existing) {
        shownIds.push(existing._id);
        continue;
      }
      const saved = await SharpQuestion.create({
        questionText,
        tagLine: q.tagLine || "",
        tags: q.tags || [],
        emoji: readEmoji(q.emoji), // [tahashika]
        themeId,
        hiddenAt: now,
      });
      insertedIds.push(saved._id);
      shownIds.push(saved._id);
    }
  } catch (error) {
    await SharpQuestion.deleteMany({ _id: { $in: insertedIds } });
    throw error;
  }

  // 先に新しい論点を出す（逆にすると、一瞬だけ論点が 0 個になる）
  await SharpQuestion.updateMany(
    { _id: { $in: shownIds } },
    { $set: { hiddenAt: null } }
  );
  const { modifiedCount } = await SharpQuestion.updateMany(
    { themeId, _id: { $nin: shownIds }, ...visibleOnly },
    { $set: { hiddenAt: now } }
  );
  console.log(
    `[QuestionGenerator] Showing ${shownIds.length} questions and hid ${modifiedCount} for theme ${themeId}.`
  );
  for (const id of shownIds) linkQuestionToAllItems(id.toString());
  return { created: shownIds.length, hidden: modifiedCount };
}

export { generateSharpQuestions };
