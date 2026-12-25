// [tahashika] 論点づくり・紐付け・レポート作成の状態管理のテスト
import { describe, expect, it } from "vitest";
import {
  countNewItems,
  endLinking,
  linkingProgress,
  reportStatus,
  startLinking,
  startReport,
  withQuestionGeneration,
} from "./generationStatus.js";

const settle = () => new Promise((r) => setTimeout(r, 10));

describe("generationStatus", () => {
  it("同じテーマの論点づくりは同時に 1 つだけ", async () => {
    let finish;
    const first = withQuestionGeneration(
      "t",
      () =>
        new Promise((r) => {
          finish = r;
        })
    );
    expect(await withQuestionGeneration("t", async () => "2")).toBeNull();
    expect(await withQuestionGeneration("other", async () => "3")).toBe("3");
    finish("1");
    expect(await first).toBe("1");
    await expect(
      withQuestionGeneration("t", async () => {
        throw new Error("x");
      })
    ).rejects.toThrow("x");
    expect(await withQuestionGeneration("t", async () => "4")).toBe("4");
  });

  it("紐付けが終わるまでレポートを始めない", async () => {
    let runs = 0;
    const run = async () => {
      runs++;
    };
    const old = startLinking("q1");
    const newer = startLinking("q1");
    endLinking("q1", old); // 後から始まった方が残る
    expect(linkingProgress("q1")).toBe(newer);
    expect(startReport("report", "q1", run)).toMatch("紐付け");
    endLinking("q1", newer);
    expect(startReport("report", "q1", run)).toBeNull();
    expect(startReport("report", "q1", run)).toMatch("作成中");
    await settle();
    expect(runs).toBe(1);
  });

  it("新しい版が保存されなかったら失敗と示す", async () => {
    startReport("debate", "q2", async () => {
      throw new Error("x");
    });
    expect(reportStatus("debate", "q2", null, []).running).toBe(true);
    await settle();
    expect(reportStatus("debate", "q2", null, [])).toMatchObject({
      running: false,
      failed: true,
    });
    const saved = { createdAt: new Date(Date.now() + 1000) };
    expect(reportStatus("debate", "q2", saved, []).failed).toBe(false);
  });

  it("レポートのあとに増えた意見を数える", () => {
    const links = [
      { linkedItemId: "a", createdAt: new Date(1) },
      { linkedItemId: "b", createdAt: new Date(3) },
    ];
    expect(countNewItems({ createdAt: new Date(2) }, links)).toBe(1);
    expect(
      countNewItems(
        {
          createdAt: new Date(9),
          sourceProblemIds: ["a"],
          sourceSolutionIds: [],
        },
        links
      )
    ).toBe(1);
    expect(
      countNewItems(
        {
          createdAt: new Date(0),
          sourceProblemIds: ["a"],
          sourceSolutionIds: ["b"],
        },
        links
      )
    ).toBe(0);
  });
});
