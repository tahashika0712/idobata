// [tahashika] 課題点・解決策に添える絵文字が、抽出と一緒に保存されることを確かめる。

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
    callLLM: async (...args) => {
      const result = await fakeCallLLM(...args);
      return result.additions && llm.extraction ? llm.extraction : result;
    },
  };
});
vi.mock("../../services/socketService.js", () => ({
  emitNewExtraction: vi.fn(),
  emitExtractionUpdate: vi.fn(),
}));

import Problem from "../../models/Problem.js";
import { readEmoji } from "../../services/opinionEmoji.js";
import { FAKE, resetFakeLlm } from "./fakeLlm.js";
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
beforeEach(async () => {
  await clearDb();
  resetFakeLlm();
  llm.extraction = null;
});

describe("意見に添える絵文字", () => {
  it("抽出と一緒に保存される。絵文字でない値は捨て、意見は残す", async () => {
    const themeId = await createTheme(app, await loginAsAdmin(app), {
      emoji: "🌱",
    });
    await request(app)
      .post(`/api/themes/${themeId}/chat/messages`)
      .send({ userId: "emoji-1", message: "ベンチが無くて困っています" })
      .expect(200);
    const detail = await waitFor(async () => {
      const { body } = await request(app).get(`/api/themes/${themeId}/detail`);
      return body.issues.length && body.solutions.length && body;
    });
    expect(detail.issues[0].emoji).toBe(FAKE.emoji);
    expect(detail.solutions[0].statement).toBe(FAKE.solution);
    expect(detail.solutions[0]).not.toHaveProperty("emoji");
    // トップページは結果を数秒使い回すので、このファイルでは 1 回だけ取る
    const top = await request(app).get("/api/top-page-data").expect(200);
    expect(
      top.body.latestOpinions.find((o) => o.type === "problem").emoji
    ).toBe(FAKE.emoji);
    expect(top.body.latestThemes[0].emoji).toBe("🌱");
  });

  it("テーマの絵文字を管理画面から決められる", async () => {
    const auth = await loginAsAdmin(app);
    const themeId = await createTheme(app, auth, { emoji: "🌱" });
    const put = (body) =>
      request(app)
        .put(`/api/themes/${themeId}`)
        .set("Authorization", auth)
        .send(body);
    const shown = async () => {
      const { body } = await request(app)
        .get(`/api/themes/${themeId}`)
        .expect(200);
      return body.emoji;
    };
    expect(await shown()).toBe("🌱");
    const list = await request(app).get("/api/themes").expect(200);
    expect(list.body[0].emoji).toBe("🌱");
    await put({ emoji: "バス" }).expect(400);
    await put({ description: "別の説明" }).expect(200);
    expect(await shown()).toBe("🌱");
    await put({ emoji: "" }).expect(200);
    expect(await shown()).toBeNull();
  });

  it("本人が話を補足して更新されたとき、絵文字が不正なら前のものを残す", async () => {
    const themeId = await createTheme(app, await loginAsAdmin(app));
    const send = (threadId) =>
      request(app)
        .post(`/api/themes/${themeId}/chat/messages`)
        .send({ userId: "emoji-2", message: "ベンチの話です", threadId })
        .expect(200);
    const { body } = await send();
    const first = await waitFor(() => Problem.findOne({ themeId }).lean());
    const update = async (statement, emoji) => {
      llm.extraction = {
        additions: [],
        updates: [{ id: String(first._id), type: "problem", statement, emoji }],
      };
      await send(body.threadId);
      return waitFor(() => Problem.findOne({ _id: first._id, statement }));
    };
    // 1 通目の抽出結果が、スレッドに記録されるのを待つ
    await waitFor(async () => {
      const { body: thread } = await request(app)
        .get(`/api/themes/${themeId}/chat/threads/${body.threadId}/extractions`)
        .query({ userId: "emoji-2" });
      return thread.problems?.length;
    });
    expect((await update("更新1", "<b>")).emoji).toBe(FAKE.emoji);
    expect((await update("更新2", "🌳")).emoji).toBe("🌳");
  });

  it.each([
    ["🚌", "🚌"],
    [" 🏥 ", "🏥"],
    ["🧑‍🌾", "🧑‍🌾"],
    ["\u{1F6E1}", "\u{1F6E1}\uFE0F"],
    ["🚌🏥", undefined],
    ["バス", undefined],
    ["1", undefined],
    ["", undefined],
    [null, undefined],
    [{}, undefined],
  ])("%j は %j として読む", (value, expected) => {
    expect(readEmoji(value)).toBe(expected);
  });
});
