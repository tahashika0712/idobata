// [tahashika] 参加者が自分の意見をレポートに反映するボタンの API を、本物の Express と MongoDB で確かめる。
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

const gate = vi.hoisted(() => ({ wait: null, fail: false, calls: 0 }));
vi.mock("../../services/llmService.js", async (importOriginal) => {
  const original = await importOriginal();
  return {
    ...original,
    callLLM: async (messages, json) => {
      gate.calls += 1;
      if (gate.wait) await gate.wait;
      if (gate.fail) throw new Error("テスト用の失敗");
      if (!json) return "<html>図</html>";
      return {
        introduction: "要点",
        issues: [{ title: "課題", description: "説明" }],
        axes: [],
        agreementPoints: ["合意"],
        disagreementPoints: ["対立"],
      };
    },
  };
});

// server.js（ポートを開く）を読み込ませない
vi.mock("../../services/socketService.js", () => ({
  emitNewExtraction: vi.fn(),
  emitExtractionUpdate: vi.fn(),
}));

import mongoose from "mongoose";
import { resetAccessControl } from "../../middleware/accessControl.js";
import AccessSetting from "../../models/AccessSetting.js";
import ChatThread from "../../models/ChatThread.js";
import QuestionLink from "../../models/QuestionLink.js";
import QuestionVisualReport from "../../models/QuestionVisualReport.js";
import ReflectionDay from "../../models/ReflectionDay.js";
import ReportExample from "../../models/ReportExample.js";
import SharpQuestion from "../../models/SharpQuestion.js";
import Theme from "../../models/Theme.js";
import { clearAccessSettingsCache } from "../../services/accessSettings.js";
import { dayKey, resetReflectionJobs } from "../../services/reflection.js";
import {
  DB_STARTUP_TIMEOUT,
  clearDb,
  setTestEnv,
  startDb,
  stopDb,
  waitFor,
} from "./helpers.js";

setTestEnv();
const { default: app } = await import("../../app.js");

beforeAll(startDb, DB_STARTUP_TIMEOUT);
afterAll(stopDb);

let theme;
let q1;
let q2;
const id = () => new mongoose.Types.ObjectId();

const url = () => `/api/themes/${theme._id}/chat/reflection`;
const status = async (userId) =>
  (await request(app).get(url()).query({ userId }).expect(200)).body;
const press = async (userId) =>
  (await request(app).post(url()).send({ userId }).expect(200)).body;
const settled = (userId) =>
  waitFor(async () => {
    const s = await status(userId);
    return s.state !== "running" && s;
  });
const setting = async (patch) => {
  await AccessSetting.findOneAndUpdate(
    { key: "global" },
    { $set: patch },
    { upsert: true }
  );
  clearAccessSettingsCache();
};

/** 意見を n 件持つ参加者を作り、各論点に紐付ける */
async function participant(userId, n, questions = [q1]) {
  const items = Array.from({ length: n }, id);
  await ChatThread.create({
    themeId: theme._id,
    userId,
    messages: [],
    extractedProblemIds: items,
  });
  for (const q of questions) {
    await QuestionLink.insertMany(
      items.map((linkedItemId) => ({
        questionId: q._id,
        linkedItemId,
        linkedItemType: "problem",
        linkType: "prompts_question",
        relevanceScore: 0.8,
      }))
    );
  }
  return items;
}

beforeEach(async () => {
  await clearDb();
  clearAccessSettingsCache();
  resetAccessControl();
  resetReflectionJobs();
  Object.assign(gate, { wait: null, fail: false, calls: 0 });
  theme = await Theme.create({ title: "広場", slug: "plaza", isActive: true });
  [q1, q2] = await SharpQuestion.create([
    { themeId: theme._id, questionText: "問い1", tagLine: "論点1" },
    { themeId: theme._id, questionText: "問い2", tagLine: "論点2" },
  ]);
});

describe("自分の意見をレポートに反映する", () => {
  it("意見が 3 件たまるまで押せない", async () => {
    await participant("a", 2);
    expect(await status("a")).toMatchObject({
      state: "collecting",
      count: 2,
      needed: 3,
    });
    expect((await press("a")).state).toBe("collecting");
    expect(gate.calls).toBe(0);
    expect(await status("nobody")).toMatchObject({
      state: "collecting",
      count: 0,
    });
  });

  it("関係する論点 1 つの 3 種類を作り、同じ意見では二度押せない", async () => {
    await participant("a", 3, [q1, q2]);
    await participant("a", 1, [q2]);
    expect(await status("a")).toMatchObject({ state: "ready", count: 4 });
    expect(await press("a")).toMatchObject({
      state: "running",
      job: { questionId: String(q2._id), title: "論点2" },
    });
    expect(await settled("a")).toMatchObject({
      state: "collecting",
      count: 0,
      job: { state: "done" },
    });
    expect(gate.calls).toBe(3);
    expect(await ReportExample.countDocuments({ questionId: q2._id })).toBe(1);
    expect(await ReportExample.countDocuments({ questionId: q1._id })).toBe(0);
  });

  it("すでに意見が入っている種類は作り直さない", async () => {
    const items = await participant("a", 3);
    await QuestionVisualReport.create({
      questionId: q1._id,
      questionText: "問い1",
      overallAnalysis: "<html></html>",
      sourceProblemIds: items,
      sourceSolutionIds: [],
    });
    await press("a");
    await settled("a");
    expect(gate.calls).toBe(2);
    expect(await QuestionVisualReport.countDocuments()).toBe(1);
  });

  it("同時に押しても 1 回だけ始まる", async () => {
    await participant("a", 3);
    await participant("b", 3);
    let open;
    gate.wait = new Promise((r) => {
      open = r;
    });
    const results = await Promise.all([press("a"), press("a"), press("b")]);
    expect(results.filter((r) => r.state === "running").length).toBeGreaterThan(
      0
    );
    expect((await ReflectionDay.findOne()).count).toBe(1);
    open();
    await settled("a");
    await settled("b");
    expect(gate.calls).toBe(3);
  });

  it("1 日の上限はサイト全体で数え、同時に押されても超えない", async () => {
    await setting({ reflection: { minOpinions: 3, questionsPerDay: 1 } });
    await participant("a", 3, [q1]);
    await participant("b", 3, [q2]);
    const results = await Promise.all([press("a"), press("b")]);
    expect(results.map((r) => r.state).sort()).toEqual(["full", "running"]);
    await settled("a");
    await settled("b");
    expect((await ReflectionDay.findOne({ day: dayKey() })).count).toBe(1);
    expect(gate.calls).toBe(3);
  });

  it("前の日に使い切っていても、今日は押せる", async () => {
    await ReflectionDay.create({ day: "2000-01-01", count: 3 });
    await participant("a", 3);
    expect((await status("a")).state).toBe("ready");
    expect(dayKey(Date.parse("2026-12-24T15:00:00Z"))).toBe("2026-12-25");
    expect(dayKey(Date.parse("2026-12-24T14:59:59Z"))).toBe("2026-12-24");
  });

  it("イベント中・上限 0・終了したテーマ・論点なしでは、出さず、始めもしない", async () => {
    await participant("a", 3);
    const refused = async () => {
      expect((await status("a")).state).toBe("hidden");
      expect((await press("a")).state).toBe("hidden");
    };
    await setting({ mode: "event" });
    await refused();
    await setting({
      mode: "normal",
      reflection: { minOpinions: 3, questionsPerDay: 0 },
    });
    await refused();
    await setting({ reflection: { minOpinions: 3, questionsPerDay: 3 } });
    expect((await status("a")).state).toBe("ready");
    await Theme.updateOne({ _id: theme._id }, { disableNewComment: true });
    await refused();
    await Theme.updateOne(
      { _id: theme._id },
      { disableNewComment: false, isActive: false }
    );
    await refused();
    await Theme.updateOne({ _id: theme._id }, { isActive: true });
    await SharpQuestion.updateMany({}, { hiddenAt: new Date() });
    await refused();
    expect(gate.calls).toBe(0);
  });

  it("失敗したら知らせ、意見は未反映のまま残る", async () => {
    await participant("a", 3);
    gate.fail = true;
    await press("a");
    expect(await settled("a")).toMatchObject({
      state: "ready",
      count: 3,
      job: { state: "failed" },
    });
  });

  it("正しくない指定を断る", async () => {
    await request(app).get(url()).expect(400);
    await request(app).post(url()).send({}).expect(400);
    await request(app)
      .post("/api/themes/xxx/chat/reflection")
      .send({ userId: "a" })
      .expect(400);
  });
});
