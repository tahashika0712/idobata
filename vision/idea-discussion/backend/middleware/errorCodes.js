// [tahashika] 失敗した応答にエラーコードを付け、管理画面「エラー確認」用に記録する（上流には無い追加）
import { recordError } from "../services/errorLog.js";

const CLIENT_TIMEOUT_MS = 28 * 1000; // 利用者の画面は 30 秒で待つのをやめる

const codeForStatus = (status) => {
  if (status === 403 || status === 404) return "C1";
  if (status >= 500) return "S1";
  return "C2";
};

export function errorCodes(req, res, next) {
  const path = req.originalUrl.split("?")[0];
  // 管理画面の操作のエラーは、その場で画面に出るので記録しない
  if (path.startsWith("/api/admin/")) return next();
  const isChat =
    req.method === "POST" && /^\/api\/themes\/[^/]+\/chat\//.test(path);
  const startedAt = Date.now();

  if (isChat) {
    const json = res.json.bind(res);
    res.json = (body) => {
      if (res.statusCode < 400) return json(body);
      const code = body?.code || codeForStatus(res.statusCode);
      res.locals.errorCode = code;
      if (!res.locals.errorDetail) res.locals.errorDetail = body?.error;
      return json({ ...body, code });
    };
  }

  res.on("close", () => {
    const user = req.body?.userId;
    if (!res.writableEnded) {
      // 返事をする前に相手がいなくなった。30 秒待っていたなら時間切れ、短ければ画面を閉じただけ
      if (isChat && Date.now() - startedAt >= CLIENT_TIMEOUT_MS) {
        recordError({ code: "N2", where: "チャット", user });
      }
      return;
    }
    if (isChat && res.statusCode >= 400) {
      recordError({
        code: res.locals.errorCode || codeForStatus(res.statusCode),
        where: "チャット",
        detail: res.locals.errorDetail,
        user,
      });
    } else if (res.statusCode >= 500) {
      recordError({
        code: "S1",
        where: "画面の表示など",
        detail: `${req.method} ${path.replace(/[0-9a-f]{24}/g, "…")} (${res.statusCode})`,
        user,
      });
    }
  });
  return next();
}
