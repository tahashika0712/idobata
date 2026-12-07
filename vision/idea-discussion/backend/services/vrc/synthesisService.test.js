import { beforeEach, describe, expect, it } from "vitest";
import { fallbackStatement } from "./synthesisStatement.js";
import {
  DONE_SEQ,
  RESULT_SEQ_BASE,
  milestonePlan,
  buildMockSynthesis,
  buildSynthesisView,
  completeSynthesis,
  failSynthesis,
  getSynthesisEvent,
  resetSynthesisState,
  sanitizeLines,
  startSynthesis,
} from "./synthesisService.js";

const THEME = "65f000000000000000000001";

function start(now = 0) {
  return startSynthesis({
    themeId: THEME,
    questionId: "q1",
    questionText: "匿名性と責任",
    problemCount: 3,
    solutionCount: 2,
    participantCount: 4,
    now,
  });
}

describe("synthesis events", () => {
  beforeEach(() => resetSynthesisState());

  it("announces start immediately and milestones as progress passes them", () => {
    const e = start(0); // 既定の想定 75 秒 → 25/50/75/90 の4段階
    const v0 = buildSynthesisView(e, 1000);
    expect(v0.status).toBe("generating");
    expect(v0.lines.map((l) => l.seq)).toEqual([1, 2]);
    expect(v0.lines[0].text).toContain("匿名性と責任");
    expect(v0.lines[1].text).toContain("参加者4名");

    const v1 = buildSynthesisView(e, 40_000); // 53%
    expect(v1.progress).toBeGreaterThanOrEqual(50);
    expect(v1.lines.map((l) => l.seq)).toEqual([1, 2, 3, 4]);
    expect(v1.lines[3].text).toMatch(/50%|半分/);
  });

  it("chooses fewer milestones for short runs", () => {
    expect(milestonePlan(15_000)).toEqual([]);
    expect(milestonePlan(40_000)).toEqual([50]);
    expect(milestonePlan(90_000)).toEqual([25, 50, 75, 90]);
  });

  it("adds overtime notices when generation runs long, before the done line", () => {
    const e = start(0);
    const v = buildSynthesisView(e, 75_000 * 2.1);
    expect(v.lines.map((l) => l.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    completeSynthesis(THEME, e.id, ["結果。"], 75_000 * 2.2);
    const done = buildSynthesisView(e, 75_000 * 2.3);
    const seqs = done.lines.map((l) => l.seq);
    expect(seqs.indexOf(DONE_SEQ)).toBeGreaterThan(seqs.indexOf(8));
  });

  it("caps progress below 100 while generating", () => {
    const e = start(0);
    expect(buildSynthesisView(e, 10 * 60_000).progress).toBe(95);
  });

  it("appends result lines after completion, keeping seq order", () => {
    const e = start(0);
    buildSynthesisView(e, 70_000);
    completeSynthesis(THEME, e.id, ["一文目。", "二文目。"], 80_000);
    const v = buildSynthesisView(getSynthesisEvent(THEME), 81_000);
    expect(v.status).toBe("done");
    expect(v.progress).toBe(100);
    const seqs = v.lines.map((l) => l.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(v.lines.at(-2)).toEqual({ seq: RESULT_SEQ_BASE, text: "一文目。" });
    expect(v.lines.at(-1)).toEqual({ seq: RESULT_SEQ_BASE + 1, text: "二文目。" });
  });

  it("skips milestones not yet announced when generation finishes early", () => {
    const e = start(0); // 想定 75 秒 → 25/50/75/90
    buildSynthesisView(e, 20_000); // 26% → 25% の節目だけ配信済み
    completeSynthesis(THEME, e.id, ["結果。"], 30_000);
    const v = buildSynthesisView(e, 31_000);
    expect(v.progress).toBe(100);
    expect(v.lines.map((l) => l.seq)).toEqual([1, 2, 3, DONE_SEQ, RESULT_SEQ_BASE]);
  });

  it("keeps milestones already announced before completion", () => {
    const e = start(0);
    buildSynthesisView(e, 60_000); // 80% → 25/50/75 配信済み
    completeSynthesis(THEME, e.id, ["結果。"], 62_000);
    const seqs = buildSynthesisView(e, 63_000).lines.map((l) => l.seq);
    expect(seqs).toEqual([1, 2, 3, 4, 5, DONE_SEQ, RESULT_SEQ_BASE]);
  });

  it("ignores completion for a stale event id", () => {
    const old = start(0);
    const cur = start(1000);
    expect(completeSynthesis(THEME, old.id, ["x"], 2000)).toBeNull();
    expect(getSynthesisEvent(THEME).id).toBe(cur.id);
    expect(getSynthesisEvent(THEME).status).toBe("generating");
  });

  it("reports failure", () => {
    const e = start(0);
    failSynthesis(THEME, e.id, 5000);
    const v = buildSynthesisView(e, 6000);
    expect(v.status).toBe("failed");
    expect(v.lines.at(-1).text).toContain("完了できませんでした");
  });

  it("sanitizes lines", () => {
    const lines = sanitizeLines(["a\n b", "", 3, "x".repeat(200), ...Array(10).fill("y")]);
    expect(lines[0]).toBe("a b");
    expect(lines[1].length).toBe(80);
    expect(lines.length).toBe(7);
  });

  it("mock cycles between generating and done", () => {
    const base = 1_200_000_000_000 - (1_200_000_000_000 % 120_000);
    expect(buildMockSynthesis(base + 5_000).status).toBe("generating");
    const done = buildMockSynthesis(base + 60_000);
    expect(done.status).toBe("done");
    expect(done.lines.some((l) => l.seq >= RESULT_SEQ_BASE)).toBe(true);
  });

  it("fallback statement uses report content", () => {
    const lines = fallbackStatement({
      report: { introduction: "要点その1。要点その2。", issues: [{ title: "A" }, { title: "B" }] },
    });
    expect(lines[0]).toBe("要点その1。");
    expect(lines[1]).toContain("「A」、「B」");
  });
});
