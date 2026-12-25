// [tahashika] 紐付け全体の同時実行数の上限
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ active: 0, max: 0, calls: 0, failEvery: 0 }));
const upsert = vi.hoisted(() => vi.fn());

vi.mock("../services/llmService.js", () => ({
  LINKING_LLM_MODEL: "@linking",
  callLLM: vi.fn(async () => {
    state.active++;
    state.calls++;
    const n = state.calls;
    state.max = Math.max(state.max, state.active);
    await new Promise((r) => setTimeout(r, 2));
    state.active--;
    if (state.failEvery && n % state.failEvery === 0) throw new Error("402");
    return {
      is_relevant: true,
      link_type: "prompts_question",
      relevanceScore: 0.9,
    };
  }),
}));
vi.mock("../services/socketService.js", () => ({
  emitExtractionUpdate: vi.fn(),
}));
vi.mock("../models/QuestionLink.js", () => ({
  default: { findOneAndUpdate: upsert },
}));
const items = (n, p) =>
  Array.from({ length: n }, (_, i) => ({
    _id: `${p}${i}`,
    statement: "s",
    themeId: "t",
  }));
vi.mock("../models/Problem.js", () => ({
  default: {
    find: async () => items(50, "p"),
    findById: async (id) => ({ _id: id, statement: "s", themeId: "t" }),
  },
}));
vi.mock("../models/Solution.js", () => ({
  default: {
    find: async () => items(32, "s"),
    findById: async (id) => ({ _id: id, statement: "s", themeId: "t" }),
  },
}));
vi.mock("../models/SharpQuestion.js", () => ({
  default: {
    find: async () => items(6, "q"),
    findById: async (id) => ({ _id: id, questionText: "q", themeId: "t" }),
  },
}));

describe("linking concurrency", () => {
  beforeEach(() => {
    Object.assign(state, { active: 0, max: 0, calls: 0, failEvery: 0 });
    upsert.mockReset();
    vi.resetModules();
    vi.unstubAllEnvs();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  const linkSix = async () => {
    const { linkQuestionToAllItems, linkItemToQuestions } = await import(
      "./linkingWorker.js"
    );
    await Promise.all([
      ...items(6, "q").map((q) => linkQuestionToAllItems(q._id)),
      linkItemToQuestions("p0", "problem"), // 同時に参加者の発言が来た場合
    ]);
  };

  it("論点を 6 つ同時に処理しても全体で 20 本までで、全件処理する", async () => {
    await linkSix();
    expect(state.max).toBe(20);
    expect(state.calls).toBe(6 * 82 + 6);
    expect(upsert).toHaveBeenCalledTimes(6 * 82 + 6);
  });

  it("失敗があっても枠が減らず、残りを最後まで処理する", async () => {
    state.failEvery = 3;
    await linkSix();
    expect(state.calls).toBe(498);
    expect(upsert).toHaveBeenCalledTimes(498 - 166);
  });

  it.each([
    ["10", 10],
    ["0", 20],
    ["abc", 20],
  ])("LLM_LINKING_CONCURRENCY=%s → %i 本", async (value, max) => {
    vi.stubEnv("LLM_LINKING_CONCURRENCY", value);
    await linkSix();
    expect(state.max).toBe(max);
  });
});
