// [tahashika] 会話の記録は、最初の発言で作る（上流には無い追加）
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

import { resetAccessControl } from "../../middleware/accessControl.js";
import ChatThread from "../../models/ChatThread.js";
import SharpQuestion from "../../models/SharpQuestion.js";
import {
  DB_STARTUP_TIMEOUT,
  clearDb,
  createTheme,
  loginAsAdmin,
  setTestEnv,
  startDb,
  stopDb,
} from "./helpers.js";

setTestEnv();
const { default: app } = await import("../../app.js");

beforeAll(startDb, DB_STARTUP_TIMEOUT);
afterAll(stopDb);

let themeId;
let questionId;
beforeEach(async () => {
  await clearDb();
  resetAccessControl();
  themeId = await createTheme(app, await loginAsAdmin(app));
  const question = await SharpQuestion.create({
    questionText: "論点",
    themeId,
  });
  questionId = String(question._id);
});

const send = (body) =>
  request(app)
    .post(`/api/themes/${themeId}/chat/messages`)
    .send({ userId: "u", message: "意見です", ...body });
const openTheme = () =>
  request(app).get(`/api/themes/${themeId}/chat/thread`).query({ userId: "u" });
const openQuestion = () =>
  request(app)
    .get("/api/themes/any/chat/thread-by-question")
    .query({ userId: "u", questionId });

describe("会話の記録を作るとき", () => {
  it("ページを開いただけでは作らない", async () => {
    for (const open of [openTheme, openQuestion]) {
      const res = await open().expect(200);
      expect(res.body).toMatchObject({ threadId: null, themeId, messages: [] });
    }
    expect(await ChatThread.countDocuments()).toBe(0);
  });

  it("論点での会話は論点に残り、テーマでの会話と混ざらない", async () => {
    const inQuestion = await send({ questionId, context: "question" });
    const inTheme = await send({ message: "テーマでの意見" });
    expect(inQuestion.body.threadId).not.toBe(inTheme.body.threadId);

    const question = await openQuestion().expect(200);
    expect(question.body.threadId).toBe(inQuestion.body.threadId);
    expect(question.body.messages[0].content).toBe("意見です");
    const theme = await openTheme().expect(200);
    expect(theme.body.threadId).toBe(inTheme.body.threadId);
    expect(theme.body.messages[0].content).toBe("テーマでの意見");
  });

  it("返事が来る前に続けて送っても、1 つの会話に両方残る", async () => {
    await Promise.all([
      send({ message: "一つ目" }),
      new Promise((r) => setTimeout(r, 30)).then(() =>
        send({ message: "二つ目" })
      ),
    ]);
    const threads = await ChatThread.find();
    expect(threads).toHaveLength(1);
    const said = threads[0].messages
      .filter((m) => m.role === "user")
      .map((m) => m.content);
    expect(said.sort()).toEqual(["一つ目", "二つ目"]);
  });

  it("もう無い会話の ID で送っても、発言は新しい会話に残る", async () => {
    const res = await send({ threadId: "0123456789abcdef01234567" }).expect(
      200
    );
    const threads = await ChatThread.find();
    expect(threads).toHaveLength(1);
    expect(res.body.threadId).toBe(String(threads[0]._id));
    expect(threads[0].messages[0].content).toBe("意見です");
  });

  it("別のテーマの論点を指定しても、その論点の会話にはならない", async () => {
    const other = await SharpQuestion.create({
      questionText: "別のテーマの論点",
      themeId: "0123456789abcdef01234567",
    });
    await send({ questionId: String(other._id), context: "question" }).expect(
      200
    );
    expect(await ChatThread.countDocuments({ questionId: other._id })).toBe(0);
  });
});
