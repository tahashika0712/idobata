import { describe, expect, it } from "vitest";
import { normalizeVrcDisplayName, truncate } from "./vrcConfig.js";
import { normalizeStance } from "./vrcStanceService.js";
import {
  buildMockWorldState,
  buildWorldState,
  byteSize,
  quadrantCluster,
} from "./worldStateBuilder.js";

const longJa = (n) => "あ".repeat(n);

describe("buildWorldState", () => {
  it("returns the documented schema with limits applied", () => {
    const questions = Array.from({ length: 8 }, (_, i) => ({
      _id: `q${i}`,
      questionText: `論点${i}`,
      tagLine: `要約${i}`,
    }));
    const supportCounts = new Map(questions.map((q, i) => [q._id, i]));
    const states = Array.from({ length: 40 }, (_, i) => ({
      vrcDisplayName: `Player${i}`,
      stanceLabel: longJa(30),
      shortSummary: longJa(100),
      posX: 2,
      posY: -3,
      posZ: -0.25,
    }));

    const ws = buildWorldState({
      theme: { title: "テーマ" },
      questions,
      supportCounts,
      participantStates: states,
      totalMessages: 12,
      now: new Date("2026-11-26T17:30:00Z"),
    });

    expect(Object.keys(ws)).toEqual([
      "updatedAt",
      "themeTitle",
      "axisLabels",
      "stats",
      "keyIssues",
      "participants",
      "reports",
      "synthesis",
    ]);
    expect(ws.updatedAt).toBe("2026-11-26T17:30:00.000Z");
    expect(ws.keyIssues).toHaveLength(5);
    expect(ws.keyIssues[0].supportCount).toBe(7); // 支持数の多い順
    expect(ws.participants.length).toBeLessThanOrEqual(32);
    const p = ws.participants[0];
    expect(p.stanceLabel).toHaveLength(15);
    expect(Array.from(p.shortSummary)).toHaveLength(60);
    expect(p.posX).toBe(1);
    expect(p.posY).toBe(-0.5);
    expect(p.clusterId).toBe(1);
    expect(byteSize(ws)).toBeLessThanOrEqual(16 * 1024);
    expect(JSON.stringify(ws)).not.toMatch(/userId|email/);
  });

  it("drops oldest participants to stay within 16KB", () => {
    const states = Array.from({ length: 32 }, (_, i) => ({
      vrcDisplayName: `${longJa(60)}${i}`,
      stanceLabel: longJa(15),
      shortSummary: longJa(60),
      posX: 0,
      posY: 0,
      posZ: 0,
    }));
    const ws = buildWorldState({
      theme: { title: "t" },
      participantStates: states,
    });
    expect(byteSize(ws)).toBeLessThanOrEqual(16 * 1024);
    expect(ws.participants.length).toBeLessThan(32);
    expect(ws.participants[0].vrcDisplayName.endsWith("0")).toBe(true);
  });

  it("dedupes participants by display name keeping the most recent", () => {
    const ws = buildWorldState({
      theme: { title: "t" },
      participantStates: [
        { vrcDisplayName: "A", stanceLabel: "new", posX: 0, posZ: 0 },
        { vrcDisplayName: "A", stanceLabel: "old", posX: 0, posZ: 0 },
      ],
    });
    expect(ws.participants).toHaveLength(1);
    expect(ws.participants[0].stanceLabel).toBe("new");
  });
});

describe("reports (whiteboard)", () => {
  const questions = Array.from({ length: 5 }, (_, i) => ({
    _id: `q${i}`,
    questionText: `問い${i}の本文`,
    tagLine: `見出し${i}`,
  }));
  const supportCounts = new Map(questions.map((q, i) => [q._id, i]));
  const report = (n) => ({
    introduction: longJa(300),
    issues: Array.from({ length: n }, (_, i) => ({
      title: `${longJa(50)}${i}`,
      description: longJa(200),
    })),
  });

  it("orders by support count, caps count and truncates text", () => {
    const reportsByQuestionId = new Map(
      questions.map((q) => [q._id, report(6)])
    );
    const ws = buildWorldState({
      theme: { title: "t" },
      questions,
      supportCounts,
      reportsByQuestionId,
    });
    expect(ws.reports.map((r) => r.questionId)).toEqual(["q4", "q3", "q2"]);
    const r = ws.reports[0];
    expect(r.question).toBe("見出し4");
    expect(Array.from(r.introduction)).toHaveLength(160);
    expect(r.items).toHaveLength(4);
    expect(Array.from(r.items[0].title)).toHaveLength(30);
    expect(Array.from(r.items[0].description)).toHaveLength(90);
  });

  it("is empty when no question has a report", () => {
    const ws = buildWorldState({ theme: { title: "t" }, questions });
    expect(ws.reports).toEqual([]);
  });

  it("drops reports before participants when over 16KB", () => {
    const reportsByQuestionId = new Map(
      questions.map((q) => [q._id, report(4)])
    );
    const states = Array.from({ length: 32 }, (_, i) => ({
      vrcDisplayName: `${longJa(40)}${i}`,
      stanceLabel: longJa(15),
      shortSummary: longJa(60),
      posX: 0,
      posZ: 0,
    }));
    const ws = buildWorldState({
      theme: { title: "t" },
      questions,
      supportCounts,
      reportsByQuestionId,
      participantStates: states,
    });
    expect(byteSize(ws)).toBeLessThanOrEqual(16 * 1024);
    expect(ws.participants).toHaveLength(32);
    expect(ws.reports.length).toBeLessThan(3);
  });
});

describe("mock world state", () => {
  it("respects count and size limits", () => {
    expect(buildMockWorldState().participants).toHaveLength(8);
    expect(buildMockWorldState().reports.length).toBeGreaterThan(0);
    const big = buildMockWorldState({ count: 100 });
    expect(big.participants).toHaveLength(32);
    expect(byteSize(big)).toBeLessThanOrEqual(16 * 1024);
    for (const p of big.participants) {
      expect(Math.abs(p.posX)).toBeLessThanOrEqual(1);
      expect(Math.abs(p.posZ)).toBeLessThanOrEqual(1);
      expect(Math.abs(p.posY)).toBeLessThanOrEqual(0.5);
    }
  });
});

describe("helpers", () => {
  it("quadrantCluster", () => {
    expect(quadrantCluster(-0.1, -0.1)).toBe(0);
    expect(quadrantCluster(0.1, -0.1)).toBe(1);
    expect(quadrantCluster(-0.1, 0.1)).toBe(2);
    expect(quadrantCluster(0.1, 0.1)).toBe(3);
  });

  it("normalizeStance clamps and derives posY", () => {
    const s = normalizeStance(
      {
        stanceLabel: longJa(20),
        shortSummary: "x",
        posX: "0.5",
        posZ: -9,
        confidence: 1,
      },
      20
    );
    expect(s.posX).toBe(0.5);
    expect(s.posZ).toBe(-1);
    expect(s.posY).toBe(0.5);
    expect(s.stanceLabel).toHaveLength(15);
    expect(normalizeStance({}, 0).posY).toBe(-0.2);
  });

  it("normalizeVrcDisplayName", () => {
    expect(normalizeVrcDisplayName("  Taro\u0007 ")).toBe("Taro");
    expect(normalizeVrcDisplayName("")).toBeNull();
    expect(normalizeVrcDisplayName(123)).toBeNull();
    expect(truncate("😀😀😀", 2)).toBe("😀😀");
  });
});
