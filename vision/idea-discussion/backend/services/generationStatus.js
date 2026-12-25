// [tahashika] 論点づくり・紐付け・レポート作成の進み具合（上流には無い追加）
// メモリ上だけに持つ。バックエンドを再起動すると処理そのものも止まるので、記録も消えてよい。

const generatingThemes = new Set();
const linking = new Map(); // questionId → { done, total }（total は件数が分かるまで null）
const reports = new Map(); // "種類:questionId" → { startedAt, running }

const key = (type, questionId) => `${type}:${questionId}`;

/** 論点づくりを同じテーマで同時に走らせない。すでに実行中なら null を返す */
export async function withQuestionGeneration(themeId, run) {
  const id = String(themeId);
  if (generatingThemes.has(id)) return null;
  generatingThemes.add(id);
  try {
    return await run();
  } finally {
    generatingThemes.delete(id);
  }
}
export const isGenerating = (themeId) => generatingThemes.has(String(themeId));

export function startLinking(questionId) {
  const progress = { done: 0, total: null };
  linking.set(String(questionId), progress);
  return progress;
}
export function endLinking(questionId, progress) {
  // 同じ論点の紐付けが後から始まっていたら、そちらの記録は消さない
  if (linking.get(String(questionId)) === progress) {
    linking.delete(String(questionId));
  }
}
export const linkingProgress = (questionId) =>
  linking.get(String(questionId)) ?? null;

export const isReportRunning = (type, questionId) =>
  Boolean(reports.get(key(type, questionId))?.running);

/**
 * レポートの作成を裏で始める。始められないときは理由を返す（始められたら null）
 * 紐付けの途中で作ると、まだ紐付いていない意見が抜けるため待ってもらう
 */
export function startReport(type, questionId, run) {
  if (linking.has(String(questionId))) {
    return "意見との紐付けがまだ終わっていません。終わってから作成してください。";
  }
  const k = key(type, questionId);
  if (reports.get(k)?.running) {
    return "作成中です。終わるまでお待ちください。";
  }
  const task = { startedAt: new Date(), running: true };
  reports.set(k, task);
  setTimeout(async () => {
    try {
      await run();
    } catch (err) {
      console.error(`[API Trigger] Error during ${k}:`, err);
    } finally {
      task.running = false;
    }
  }, 0);
  return null;
}

/** 画面に出すレポートの状態。latest は最新の版（なければ null）、links はその論点の紐付け */
export function reportStatus(type, questionId, latest, links) {
  const task = reports.get(key(type, questionId));
  const running = Boolean(task?.running);
  return {
    createdAt: latest?.createdAt ?? null,
    newItems: latest ? countNewItems(latest, links) : 0,
    running,
    failed: Boolean(
      task && !running && !(latest && latest.createdAt >= task.startedAt)
    ),
  };
}

/** レポートを作ったあとに増えた意見の紐付け */
export function newLinks(report, links) {
  if (report.sourceProblemIds && report.sourceSolutionIds) {
    const used = new Set(
      [...report.sourceProblemIds, ...report.sourceSolutionIds].map(String)
    );
    return links.filter((l) => !used.has(String(l.linkedItemId)));
  }
  // 使った意見を記録していない古いレポートは、日時で比べる
  return links.filter((l) => l.createdAt > report.createdAt);
}

/** レポートを作ったあとに増えた意見の数 */
export const countNewItems = (report, links) => newLinks(report, links).length;
