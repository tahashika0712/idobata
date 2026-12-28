// [tahashika] AI の費用が、参加者のボタンの分とそれ以外に分かれて記録・集計されることを確かめる。
// 差し替えるのは OpenAI クライアントだけで、callLLM・作成処理・管理用 API は本物を通す。
import request from "supertest";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from "vitest";

const ai = vi.hoisted(() => ({ create: null }));
vi.mock("openai", () => ({
  default: class {
    chat = { completions: { create: (options) => ai.create(options) } };
  },
}));

// server.js（ポートを開く）を読み込ませない
vi.mock("../../services/socketService.js", () => ({
  emitNewExtraction: vi.fn(),
  emitExtractionUpdate: vi.fn(),
}));

import mongoose from "mongoose";
import AiUsage from "../../models/AiUsage.js";
import ChatThread from "../../models/ChatThread.js";
import QuestionLink from "../../models/QuestionLink.js";
import ReflectionRun from "../../models/ReflectionRun.js";
import SharpQuestion from "../../models/SharpQuestion.js";
import Theme from "../../models/Theme.js";
import { callLLM } from "../../services/llmService.js";
import { resetReflectionJobs } from "../../services/reflection.js";
import {
  DB_STARTUP_TIMEOUT,
  clearDb,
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

const reply = (options, cost = 0.01) => ({
  choices: [
    {
      message: {
        content: options.response_format
          ? JSON.stringify({
              introduction: "要点",
              issues: [{ title: "課題", description: "説明" }],
              axes: [],
              agreementPoints: ["合意"],
              disagreementPoints: ["対立"],
            })
          : "<html>図</html>",
      },
    },
  ],
  usage: { cost },
});
const ask = (...args) => callLLM([{ role: "user", content: "あ" }], ...args);
const recorded = (n) =>
  waitFor(async () => (await AiUsage.countDocuments()) === n);

let auth;
const usage = async (days = 30) =>
  (
    await request(app)
      .get("/api/admin/ai-usage")
      .query({ days })
      .set("Authorization", auth)
      .expect(200)
  ).body;

beforeEach(async () => {
  await clearDb();
  resetReflectionJobs();
  ai.create = async (options) => reply(options);
  vi.stubGlobal("fetch", async () => {
    throw new Error("テストから外へは出ない");
  });
  auth = await loginAsAdmin(app);
});
afterEach(() => vi.unstubAllGlobals());

it("参加者のボタンの回数と費用を、それ以外の費用と分けて集計する", async () => {
  const theme = await Theme.create({
    title: "広場",
    slug: "p",
    isActive: true,
  });
  const question = await SharpQuestion.create({
    themeId: theme._id,
    questionText: "問い",
    tagLine: "論点",
  });
  const items = [1, 2, 3].map(() => new mongoose.Types.ObjectId());
  await ChatThread.create({
    themeId: theme._id,
    userId: "a",
    messages: [],
    extractedProblemIds: items,
  });
  await QuestionLink.insertMany(
    items.map((linkedItemId) => ({
      questionId: question._id,
      linkedItemId,
      linkedItemType: "problem",
      linkType: "prompts_question",
      relevanceScore: 0.8,
    }))
  );
  await ask(false, "@chat");
  await ask(true, "@pro", { purpose: "report" }); // 管理者が作った分
  await request(app)
    .post(`/api/themes/${theme._id}/chat/reflection`)
    .send({ userId: "a" })
    .expect(200);
  await waitFor(() => ReflectionRun.exists({ state: "done" }));
  await recorded(5);

  const body = await usage();
  const rows = body.purposes.map((p) => [p.purpose, p.participant, p.count]);
  expect(rows.sort()).toEqual([
    ["chat", false, 1],
    ["debate", true, 1],
    ["report", false, 1],
    ["report", true, 1],
    ["visual", true, 1],
  ]);
  expect(body.participantRuns).toBe(1);
  expect(body.runs).toHaveLength(1);
  expect(body.runs[0]).toMatchObject({
    title: "論点",
    types: ["report", "debate", "visual"],
    state: "done",
  });
  expect(body.runs[0].cost).toBeCloseTo(0.03);
  expect(body.daily).toHaveLength(1);
  expect(body.daily[0].cost).toBeCloseTo(0.05);
  expect(body.daily[0].participantCost).toBeCloseTo(0.03);
  expect(body.account).toBeNull();
  expect(body.google).toBeNull();
  expect(JSON.stringify(body)).not.toContain('"a"'); // 誰が押したかは残さない
});

it("Google に直接つないだ分は、料金表から計算した費用で記録する", async () => {
  vi.stubEnv("GEMINI_API_KEY", "test-google-key");
  try {
    ai.create = async () => ({
      choices: [{ message: { content: "返事" } }],
      usage: { prompt_tokens: 1e6, completion_tokens: 0, total_tokens: 1e6 },
    });
    await callLLM(
      [{ role: "user", content: "a" }],
      false,
      "google/gemini-3.5-flash-lite"
    );
    await waitFor(async () => (await AiUsage.countDocuments()) === 1);
    const { body } = await request(app)
      .get("/api/admin/ai-usage")
      .set("Authorization", auth)
      .expect(200);
    expect(body.google).toMatchObject({
      enabled: true,
      paused: false,
      count: 1,
    });
    expect(body.google.cost).toBeCloseTo(0.3);
  } finally {
    vi.unstubAllEnvs();
  }
});

it("応答が使えなくても費用を残し、金額が無い応答は不明として数える", async () => {
  ai.create = async () => ({
    choices: [{ message: { content: "JSON ではない" } }],
    usage: { cost: 0.02 },
  });
  await expect(ask(true, "@extraction")).rejects.toThrow("valid JSON");
  ai.create = async (options) => ({ ...reply(options), usage: undefined });
  await ask(false, "vendor/model");
  await recorded(2);
  const { purposes } = await usage();
  expect(purposes).toContainEqual({
    purpose: "extraction",
    participant: false,
    count: 1,
    cost: 0.02,
    unknown: 0,
  });
  expect(purposes).toContainEqual({
    purpose: "test",
    participant: false,
    count: 1,
    cost: 0,
    unknown: 1,
  });
});

it("期間で絞り、止まったままの作成は「止まった」にする", async () => {
  const old = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
  await AiUsage.create({ purpose: "chat", cost: 1, at: old });
  await ReflectionRun.create({
    title: "古い",
    types: ["visual"],
    startedAt: old,
  });
  expect((await usage(7)).purposes).toEqual([]);
  expect((await usage(7)).runs).toEqual([]);
  const all = await usage(0);
  expect(all.purposes[0].cost).toBe(1);
  expect(all.runs[0].state).toBe("stopped");
  await request(app)
    .get("/api/admin/ai-usage?days=5")
    .set("Authorization", auth)
    .expect(400);
});
