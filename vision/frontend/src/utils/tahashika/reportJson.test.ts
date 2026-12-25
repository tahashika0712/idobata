import { describe, expect, it } from "vitest";
import { debateToJson, opinionToJson } from "./reportJson";

const meta = { version: 2, createdAt: "2026-12-24T01:46:53.268Z" };
const internal = { _id: "x", __v: 0, questionId: "q", sourceProblemIds: ["p"] };

describe("レポートの JSON", () => {
  it("本文をそのまま残し、管理用の値を除く", () => {
    const debate = {
      axes: [
        { title: "軸", options: [{ label: "A", description: "<b>\n説明" }] },
      ],
      agreementPoints: ["合意"],
      disagreementPoints: ["対立"],
    };
    const axes = debate.axes.map((a) => ({
      ...a,
      _id: "x",
      options: a.options.map((o) => ({ ...o, _id: "x" })),
    }));
    expect(debateToJson({ ...internal, ...meta, ...debate, axes })).toEqual({
      ...meta,
      ...debate,
    });
    const opinion = {
      introduction: "要点",
      issues: [{ title: "課題", description: "説明" }],
    };
    const issues = opinion.issues.map((i) => ({ ...i, _id: "x" }));
    expect(opinionToJson({ ...internal, ...meta, ...opinion, issues })).toEqual(
      {
        ...meta,
        ...opinion,
      }
    );
  });
});
