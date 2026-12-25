// [tahashika] 「寄せられた意見」への反応から始める対話を、本物の Express と MongoDB で確かめる。
// 元の意見が変わらないこと、他の人の意見のコピーが増えないことを中心に見る。

import mongoose from "mongoose";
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

const llm = vi.hoisted(() => ({ extraction: null }));
vi.mock("../../services/llmService.js", async (importOriginal) => {
  const original = await importOriginal();
  const { fakeCallLLM } = await import("./fakeLlm.js");
  return {
    ...original,
    callLLM: async (messages, json, ...rest) => {
      const result = await fakeCallLLM(messages, json, ...rest);
      return result.additions && llm.extraction ? llm.extraction : result;
    },
  };
});
vi.mock("../../services/socketService.js", () => ({
  emitNewExtraction: vi.fn(),
  emitExtractionUpdate: vi.fn(),
}));

import ChatThread from "../../models/ChatThread.js";
import Problem from "../../models/Problem.js";
import Solution from "../../models/Solution.js";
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

const STATEMENT = "夜はバスが無く、帰宅できない人がいる";
let auth;
let themeId;
let opinion;
let reader;
let count = 0;

const post = (body, theme = themeId) =>
  request(app)
    .post(`/api/themes/${theme}/chat/messages`)
    .send({ userId: reader, ...body });
const react = (over = {}) => ({
  origin: {
    type: "problem",
    id: String(opinion._id),
    reaction: "agree",
    ...over,
  },
});
const ofKind = (kind) => calls.filter((c) => c.kind === kind);

beforeAll(startDb, DB_STARTUP_TIMEOUT);
afterAll(stopDb);
beforeEach(async () => {
  await clearDb();
  resetFakeLlm();
  llm.extraction = null;
  reader = `reader-${++count}`; // 1 人あたりの送信回数の制限にかからないよう、毎回変える
  auth = await loginAsAdmin(app);
  themeId = await createTheme(app, auth);
  const author = await ChatThread.create({ userId: "author", themeId });
  opinion = await Problem.create({
    statement: STATEMENT,
    sourceOriginId: author._id,
    sourceType: "chat",
    themeId,
  });
});

describe("「寄せられた意見」への反応", () => {
  it("対話が始まり、AI に起点の意見が伝わる。押しただけでは意見は増えない", async () => {
    const res = await post(react()).expect(200);

    const { messages } = await ChatThread.findById(res.body.threadId).lean();
    expect(messages.map((m) => m.content)[0]).toBe("私もそう思う");
    expect(messages[0].origin).toMatchObject({
      type: "problem",
      reaction: "agree",
      statement: STATEMENT,
    });
    expect(ofKind("chat")[0].prompt).toContain(STATEMENT);

    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(ofKind("extraction")).toHaveLength(0);
    expect(await Problem.countDocuments()).toBe(1);
    expect(await Solution.countDocuments()).toBe(0);
  });

  it("続けて自分の言葉で話すと意見が増え、元の意見は変わらない", async () => {
    const before = await Problem.findById(opinion._id).lean();
    // AI が誤って他の人の意見の更新を返しても、書き換えない
    llm.extraction = {
      additions: [{ type: "problem", statement: "夜勤の人が帰れない" }],
      updates: [
        {
          id: String(opinion._id),
          type: "problem",
          statement: "書き換え",
          emoji: "🚕",
        },
      ],
    };
    const { body } = await post(react({ reaction: "differ" })).expect(200);
    await post({
      message: "夜勤明けは始発まで待ちます",
      threadId: body.threadId,
    }).expect(200);
    await waitFor(async () => {
      const thread = await ChatThread.findById(body.threadId).lean();
      return thread.extractedProblemIds.length === 1;
    });

    expect(await Problem.findById(opinion._id).lean()).toEqual(before);
    expect(await Problem.countDocuments()).toBe(2);
    // 2 通目でも起点が伝わり、抽出の AI には「他の人の意見」だと伝わる
    expect(ofKind("chat")[1].prompt).toContain(STATEMENT);
    expect(ofKind("extraction")[0].prompt).toContain(
      "Opinion of ANOTHER participant"
    );
  });

  it("反応の無い対話には、起点の文脈が付かない", async () => {
    await post({ message: "ベンチが欲しい" }).expect(200);
    await waitFor(() => ofKind("extraction").length === 1);
    for (const call of calls) {
      expect(call.prompt).not.toContain("起点の意見");
      expect(call.prompt).not.toContain("ANOTHER participant");
    }
  });

  it("不正な形・無い意見・別のテーマの意見は断り、何も保存しない", async () => {
    await post(react({ type: "question" })).expect(400);
    await post(react({ type: "constructor" })).expect(400);
    await post(react({ reaction: "hack" })).expect(400);
    await post(react({ id: { $ne: null } })).expect(400);
    await post({ origin: null }).expect(400);
    await post(react({ id: String(new mongoose.Types.ObjectId()) })).expect(
      404
    );
    await post(react(), await createTheme(app, auth)).expect(404);
    expect(calls).toHaveLength(0);
    expect(await ChatThread.countDocuments()).toBe(1);
  });

  it("他の人のスレッドには反応を書き込めない", async () => {
    const other = await ChatThread.findOne({ userId: "author" });
    await post({ ...react(), threadId: String(other._id) }).expect(403);
  });

  it("本人にだけ「自分の意見」の印が付き、スレッドの ID は漏れない", async () => {
    const mine = async (query) => {
      const res = await request(app)
        .get(`/api/themes/${themeId}/detail`)
        .query(query)
        .expect(200);
      expect(res.body.issues[0]).not.toHaveProperty("sourceOriginId");
      expect(res.body.issues[0].statement).toBe(STATEMENT);
      return res.body.issues[0].isMine;
    };
    expect(await mine({ userId: "author" })).toBe(true);
    expect(await mine({ userId: "reader" })).toBe(false);
    expect(await mine({})).toBe(false);
    expect(await mine({ "userId[$ne]": "x" })).toBe(false);
  });
});
