// [tahashika] はじめての人向けの体験：練習の会話が、本物の意見や一覧に混ざらないことを確かめる
import request from "supertest";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("../../services/llmService.js", async (importOriginal) => {
  const original = await importOriginal();
  const { fakeCallLLM } = await import("./fakeLlm.js");
  return { ...original, callLLM: fakeCallLLM };
});
vi.mock("../../services/socketService.js", () => ({
  emitNewExtraction: vi.fn(),
  emitExtractionUpdate: vi.fn(),
}));

import mongoose from "mongoose";
import { resetAccessControl } from "../../middleware/accessControl.js";
import ChatThread from "../../models/ChatThread.js";
import Problem from "../../models/Problem.js";
import QuestionVisualReport from "../../models/QuestionVisualReport.js";
import SharpQuestion from "../../models/SharpQuestion.js";
import Theme from "../../models/Theme.js";
import { calls, resetFakeLlm } from "./fakeLlm.js";
import {
  DB_STARTUP_TIMEOUT,
  clearDb,
  createTheme,
  loginAsAdmin,
  setTestEnv,
  startDb,
  stopDb,
  waitFor,
} from "./helpers.js";

setTestEnv();
const { default: app } = await import("../../app.js");

beforeAll(startDb, DB_STARTUP_TIMEOUT);
afterAll(stopDb);

let auth;
beforeEach(async () => {
  await clearDb();
  resetAccessControl();
  resetFakeLlm();
  auth = await loginAsAdmin(app);
});

const load = async () =>
  (await request(app).get("/api/tutorial").expect(200)).body;
const say = (themeId, questionId) =>
  request(app)
    .post(`/api/themes/${themeId}/chat/messages`)
    .send({
      userId: "u",
      message: "こんにちは",
      questionId,
      context: "question",
    })
    .expect(200);

describe("練習用のテーマ", () => {
  it("同時に開かれても 1 つだけ作り、管理画面で直した内容は上書きしない", async () => {
    const [first] = await Promise.all([load(), load(), load()]);
    expect(await Theme.countDocuments()).toBe(1);
    expect(await SharpQuestion.countDocuments()).toBe(1);

    await Theme.updateOne({ _id: first.theme._id }, { title: "直した題名" });
    expect((await load()).theme.title).toBe("直した題名");
  });

  it("参加者向けの一覧とトップページには出ないが、ページは開ける", async () => {
    const { theme, questionId } = await load();
    const list = await request(app).get("/api/themes").expect(200);
    expect(list.body).toEqual([]);
    const top = await request(app).get("/api/top-page-data").expect(200);
    expect(top.body.latestThemes).toEqual([]);
    expect(top.body.latestQuestions).toEqual([]);

    const detail = await request(app)
      .get(`/api/themes/${theme._id}/detail`)
      .expect(200);
    expect(detail.body.keyQuestions.map((q) => q._id)).toEqual([questionId]);
    await request(app)
      .get(`/api/themes/${theme._id}/questions/${questionId}/details`)
      .expect(200);
  });

  it("練習の会話には返事をするが、意見は取り出さない", async () => {
    const { theme, questionId } = await load();
    const res = await say(theme._id, questionId);
    expect(res.body.response).toBeTruthy();
    expect((await ChatThread.findOne()).messages).toHaveLength(2);

    // 同じ発言でも、本物のテーマなら意見が取り出される（待てば届くことの確認も兼ねる）
    const realId = await createTheme(app, auth);
    const real = await SharpQuestion.create({
      questionText: "論点",
      themeId: realId,
    });
    await say(realId, String(real._id));
    await waitFor(async () => (await Problem.countDocuments()) > 0);
    expect(await Problem.countDocuments({ themeId: theme._id })).toBe(0);
    expect(calls.filter((c) => c.kind === "chat")).toHaveLength(2);
  });
});

describe("お手本のレポート", () => {
  const addReport = async (themeId, opinions, fields = {}) => {
    const question = await SharpQuestion.create({
      questionText: "論点",
      themeId,
      ...fields,
    });
    await QuestionVisualReport.create({
      questionId: question._id,
      questionText: "論点",
      overallAnalysis: "<html></html>",
      sourceProblemIds: Array.from(
        { length: opinions },
        () => new mongoose.Types.ObjectId()
      ),
    });
    return String(question._id);
  };

  it("まだ無ければ null を返す", async () => {
    await createTheme(app, auth);
    expect((await load()).sample).toBeNull();
  });

  it("公開中で表示中の論点から、一番多くの意見で作ったものを選ぶ", async () => {
    const open = await createTheme(app, auth, { isActive: true });
    const closed = await createTheme(app, auth, { isActive: false });
    await addReport(open, 2);
    const best = await addReport(open, 5);
    await addReport(open, 8, { hiddenAt: new Date() });
    await addReport(closed, 9);
    expect((await load()).sample).toEqual({ themeId: open, questionId: best });
  });
});
