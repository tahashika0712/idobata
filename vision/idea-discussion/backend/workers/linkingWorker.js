import pLimit from "p-limit";
import Problem from "../models/Problem.js";
import QuestionLink from "../models/QuestionLink.js";
import SharpQuestion from "../models/SharpQuestion.js";
import Solution from "../models/Solution.js";
import { visibleOnly } from "../models/questionVisibility.js"; // [tahashika]
import { endLinking, startLinking } from "../services/generationStatus.js"; // [tahashika]
import { LINKING_LLM_MODEL, callLLM } from "../services/llmService.js"; // [tahashika] LINKING_LLM_MODEL
import { emitExtractionUpdate } from "../services/socketService.js";

const DEFAULT_CONCURRENCY_LIMIT = 10; // Set the concurrency limit here

// [tahashika] 上の制限は論点 1 つごとなので、論点を 6 つ作ると最大 60 本が同時に走り、OpenRouter の
// 料金枠（呼び出しごとに上限分を先に確保）を超えて 402 で断られやすい。紐付け全体での上限を別に設ける。
// 再試行の待ち時間も 1 本と数えるので、混んでいるときは自然に流量が落ちる。
const envConcurrency = Number(process.env.LLM_LINKING_CONCURRENCY);
const TOTAL_CONCURRENCY_LIMIT =
  Number.isInteger(envConcurrency) && envConcurrency > 0 ? envConcurrency : 20;
const LINKING_TIMEOUT_MS = 180 * 1000; // 応答が返らない呼び出しが枠を塞ぎ続けないようにする
const totalLimit = pLimit(TOTAL_CONCURRENCY_LIMIT);
const judgeLink = (messages) =>
  totalLimit(() =>
    callLLM(messages, true, LINKING_LLM_MODEL, {
      timeoutMs: LINKING_TIMEOUT_MS,
    })
  );

// [tahashika] 関連度がこれ未満の「関係あり」は保存しない。安いモデル（Haiku）は弱い関係も「関係あり」に
// しがちなため。2026-12-18 の比較で、0.5 以上に絞ると Gemini 3.8 Flash との一致率が 78% → 87% になった。
// 点数が返ってこない場合は上流どおり 0.8 とみなす。
const MIN_LINK_RELEVANCE = 0.5;
function isLinkWorthSaving(llmResponse) {
  if (!llmResponse?.is_relevant) return false;
  const score = llmResponse.relevanceScore || 0.8;
  return score >= MIN_LINK_RELEVANCE;
}

/**
 * Links a specific Problem or Solution item to relevant SharpQuestions using LLM.
 * @param {string} itemId - The ID of the Problem or Solution item.
 * @param {'problem' | 'solution'} itemType - The type of the item ('problem' or 'solution').
 */
async function linkItemToQuestions(itemId, itemType) {
  console.log(`[LinkingWorker] Starting linking for ${itemType} ID: ${itemId}`);
  try {
    let item;
    if (itemType === "problem") {
      item = await Problem.findById(itemId);
    } else if (itemType === "solution") {
      item = await Solution.findById(itemId);
    } else {
      console.error(`[LinkingWorker] Invalid itemType: ${itemType}`);
      return;
    }

    if (!item) {
      console.error(`[LinkingWorker] ${itemType} not found with ID: ${itemId}`);
      return;
    }

    const itemStatement =
      itemType === "problem" ? item.statement : item.statement;
    if (!itemStatement) {
      console.warn(
        `[LinkingWorker] Statement is empty for ${itemType} ID: ${itemId}. Skipping linking.`
      );
      return;
    }

    // Get the theme ID from the item
    const itemThemeId = item.themeId;
    if (!itemThemeId) {
      console.error(
        `[LinkingWorker] ${itemType} ${itemId} does not have a themeId. Cannot proceed with linking.`
      );
      return;
    }

    // Only fetch questions from the same theme
    const questions = await SharpQuestion.find({
      themeId: itemThemeId,
      ...visibleOnly, // [tahashika]
    });
    if (questions.length === 0) {
      console.log(
        `[LinkingWorker] No sharp questions found in theme ${itemThemeId} to link against.`
      );
      return;
    }

    console.log(
      `[LinkingWorker] Found ${questions.length} questions in theme ${itemThemeId}. Checking links for ${itemType} ID: ${itemId}`
    );

    for (const question of questions) {
      const promptMessages = [
        {
          role: "system",
          content: `You are an AI assistant that determines the relationship between a "Sharp Question" (often in "How might we..." format) and a "Statement" (which can be a Problem or a Solution).
Your task is to analyze the provided Question and Statement and determine if the Statement either:
1.  **Prompts the Question (link_type: "prompts_question"):** The Problem statement directly leads to or exemplifies the core issue addressed by the Question.
2.  **Answers the Question (link_type: "answers_question"):** The Solution statement offers a potential way to address the challenge posed by the Question.

Respond ONLY in JSON format with the following structure:
{
  "is_relevant": boolean, // true if the statement prompts or answers the question, false otherwise
  "link_type": "prompts_question" | "answers_question" | null, // The type of link, or null if not relevant
  "rationale": string, // A brief explanation for your decision (max 1-2 sentences)
  "relevanceScore": number // A score between 0.0 and 1.0 indicating relevance. 1 if it has clear, direct and strong relevance. 0.5 if it has some relevance. 0.0 if not relevant.
}`,
        },
        {
          role: "user",
          content: `Sharp Question: "${question.questionText}"

Statement (${itemType}): "${itemStatement}"

Analyze the relationship and provide the JSON output.`,
        },
      ];

      try {
        const llmResponse = await judgeLink(promptMessages); // Request JSON output ([tahashika] 紐付け用モデル・全体の同時実行数を制限)

        if (isLinkWorthSaving(llmResponse)) {
          // [tahashika] 関連度 0.5 未満は保存しない
          console.log(
            `[LinkingWorker] Found relevant link: Question ${question._id} <-> ${itemType} ${itemId} (Type: ${llmResponse.link_type})`
          );
          await QuestionLink.findOneAndUpdate(
            { questionId: question._id, linkedItemId: item._id },
            {
              questionId: question._id,
              linkedItemId: item._id,
              linkedItemType: itemType,
              linkType: llmResponse.link_type,
              relevanceScore: llmResponse.relevanceScore || 0.8, // Default score if missing
              rationale: llmResponse.rationale || "N/A",
            },
            { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
          );
        } else {
          // Optional: Log if not relevant or if response format is wrong
          // console.log(`[LinkingWorker] No relevant link found or invalid response for Question ${question._id} and ${itemType} ${itemId}`);
        }
      } catch (llmError) {
        console.error(
          `[LinkingWorker] LLM call failed for Question ${question._id} and ${itemType} ${itemId}:`,
          llmError
        );
        // Continue to the next question even if one LLM call fails
      }
    }

    console.log(
      `[LinkingWorker] Finished linking for ${itemType} ID: ${itemId}`
    );

    // Use the itemThemeId we already have
    if (itemThemeId) {
      emitExtractionUpdate(itemThemeId, null, itemType, item);
    }
  } catch (error) {
    console.error(
      `[LinkingWorker] Error processing linking for ${itemType} ID ${itemId}:`,
      error
    );
  }
}
/**
 * Links a specific SharpQuestion to a specific Problem or Solution item using LLM.
 * @param {string} questionId - The ID of the SharpQuestion.
 * @param {string} itemId - The ID of the Problem or Solution item.
 * @param {'problem' | 'solution'} itemType - The type of the item ('problem' or 'solution').
 */
async function linkSpecificQuestionToItem(questionId, itemId, itemType) {
  try {
    const question = await SharpQuestion.findById(questionId);
    if (!question) {
      console.error(
        `[LinkingWorker] SharpQuestion not found with ID: ${questionId}`
      );
      return;
    }

    let item;
    if (itemType === "problem") {
      item = await Problem.findById(itemId);
    } else if (itemType === "solution") {
      item = await Solution.findById(itemId);
    } else {
      console.error(`[LinkingWorker] Invalid itemType: ${itemType}`);
      return;
    }

    if (!item) {
      console.error(`[LinkingWorker] ${itemType} not found with ID: ${itemId}`);
      return;
    }

    const itemStatement = item.statement;
    if (!itemStatement) {
      console.warn(
        `[LinkingWorker] Statement is empty for ${itemType} ID: ${itemId}. Skipping linking.`
      );
      return;
    }

    const promptMessages = [
      {
        role: "system",
        content: `You are an AI assistant that determines the relationship between a "Sharp Question" (often in "How might we..." format) and a "Statement" (which can be a Problem or a Solution).
Your task is to analyze the provided Question and Statement and determine if the Statement either:
1.  **Prompts the Question (link_type: "prompts_question"):** The Problem statement directly leads to or exemplifies the core issue addressed by the Question.
2.  **Answers the Question (link_type: "answers_question"):** The Solution statement offers a potential way to address the challenge posed by the Question.

Respond ONLY in JSON format with the following structure:
{
  "is_relevant": boolean, // true if the statement prompts or answers the question, false otherwise
  "link_type": "prompts_question" | "answers_question" | null, // The type of link, or null if not relevant
  "rationale": string, // A brief explanation for your decision (max 1-2 sentences)
  "relevanceScore": number // A score between 0.0 and 1.0 indicating relevance. 1 if it has clear, direct and strong relevance. 0.5 if it has some relevance. 0.0 if not relevant.
}`,
      },
      {
        role: "user",
        content: `Sharp Question: "${question.questionText}"

Statement (${itemType}): "${itemStatement}"

Analyze the relationship and provide the JSON output.`,
      },
    ];

    try {
      const llmResponse = await judgeLink(promptMessages); // Request JSON output ([tahashika] 紐付け用モデル・全体の同時実行数を制限)

      if (isLinkWorthSaving(llmResponse)) {
        // [tahashika] 関連度 0.5 未満は保存しない
        console.log(
          `[LinkingWorker] Found relevant link: Question ${questionId} <-> ${itemType} ${itemId} (Type: ${llmResponse.link_type})`
        );
        await QuestionLink.findOneAndUpdate(
          { questionId: questionId, linkedItemId: itemId },
          {
            questionId: questionId,
            linkedItemId: itemId,
            linkedItemType: itemType,
            linkType: llmResponse.link_type,
            relevanceScore: llmResponse.relevanceScore || 0.8, // Default score if missing
            rationale: llmResponse.rationale || "N/A",
          },
          { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
        );
      } else {
        // Optional: Log if not relevant or if response format is wrong
        // console.log(`[LinkingWorker] No relevant link found or invalid response for Question ${questionId} and ${itemType} ${itemId}`);
      }
    } catch (llmError) {
      console.error(
        `[LinkingWorker] LLM call failed for Question ${questionId} and ${itemType} ${itemId}:`,
        llmError
      );
    }
  } catch (error) {
    console.error(
      `[LinkingWorker] Error processing specific linking for Question ${questionId} and ${itemType} ${itemId}:`,
      error
    );
  }
}

/**
 * Links all existing Problems and Solutions to a specific SharpQuestion.
 * Typically called after a new question is generated.
 * @param {string} questionId - The ID of the newly generated SharpQuestion.
 */
async function linkQuestionToAllItems(questionId) {
  const concurrencyLimit = DEFAULT_CONCURRENCY_LIMIT;
  console.log(
    `[LinkingWorker] Starting linking for new Question ID: ${questionId} with concurrency ${concurrencyLimit}`
  );
  const limit = pLimit(concurrencyLimit);
  const tracker = startLinking(questionId); // [tahashika] 管理画面に進み具合を出す
  let completedTasks = 0;
  let totalTasks = 0;

  try {
    const question = await SharpQuestion.findById(questionId);
    if (!question) {
      console.error(
        `[LinkingWorker] SharpQuestion not found with ID: ${questionId}`
      );
      return;
    }

    // Get the theme ID from the question
    const themeId = question.themeId;
    if (!themeId) {
      console.error(
        `[LinkingWorker] Question ${questionId} does not have a themeId. Cannot proceed with linking.`
      );
      return;
    }

    // Only fetch problems and solutions from the same theme
    const problems = await Problem.find({ themeId });
    const solutions = await Solution.find({ themeId });

    totalTasks = problems.length + solutions.length;
    tracker.total = totalTasks;
    console.log(
      `[LinkingWorker] Linking Question ${questionId} to ${problems.length} problems and ${solutions.length} solutions from theme ${themeId}. Total tasks: ${totalTasks}`
    );

    const tasks = [];

    // Prepare tasks for problems
    for (const problem of problems) {
      tasks.push(
        limit(async () => {
          try {
            await linkSpecificQuestionToItem(
              questionId,
              problem._id.toString(),
              "problem"
            );
          } finally {
            completedTasks++;
            tracker.done = completedTasks;
            const progress =
              totalTasks > 0
                ? Math.round((completedTasks / totalTasks) * 100)
                : 100;
            console.log(
              `[LinkingWorker] Progress for Q ${questionId}: ${completedTasks}/${totalTasks} (${progress}%)`
            );
          }
        })
      );
    }

    // Prepare tasks for solutions
    for (const solution of solutions) {
      tasks.push(
        limit(async () => {
          try {
            await linkSpecificQuestionToItem(
              questionId,
              solution._id.toString(),
              "solution"
            );
          } finally {
            completedTasks++;
            tracker.done = completedTasks;
            const progress =
              totalTasks > 0
                ? Math.round((completedTasks / totalTasks) * 100)
                : 100;
            console.log(
              `[LinkingWorker] Progress for Q ${questionId}: ${completedTasks}/${totalTasks} (${progress}%)`
            );
          }
        })
      );
    }

    // Execute all tasks concurrently
    await Promise.all(tasks);

    console.log(
      `[LinkingWorker] Finished linking for new Question ID: ${questionId}`
    );
  } catch (error) {
    console.error(
      `[LinkingWorker] Error processing linking for Question ID ${questionId}:`,
      error
    );
  } finally {
    endLinking(questionId, tracker);
  }
}

export {
  linkItemToQuestions,
  linkQuestionToAllItems,
  linkSpecificQuestionToItem,
};
