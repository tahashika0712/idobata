import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type TutorialInfo,
  getTutorialSeen,
  placeBubble,
  stepAfterMove,
} from "./tutorial";

const info: TutorialInfo = {
  theme: { _id: "T", title: "練習" },
  questionId: "Q",
  sample: { themeId: "R", questionId: "S" },
};

describe("stepAfterMove", () => {
  it("押した先のページに合わせて進む", () => {
    expect(stepAfterMove("theme", "/themes/T", info)).toBe("question");
    expect(stepAfterMove("question", "/themes/T/questions/Q", info)).toBe(
      "open"
    );
  });

  it("同じページの中では、段階を変えない", () => {
    expect(stepAfterMove("explain", "/themes/T/questions/Q", info)).toBe(
      "explain"
    );
    expect(stepAfterMove("illustration", "/themes/R/questions/S", info)).toBe(
      "illustration"
    );
  });

  it("ブラウザで戻ったら、そのページの段階に戻る", () => {
    expect(stepAfterMove("talk", "/themes/T", info)).toBe("question");
    expect(stepAfterMove("question", "/top", info)).toBe("theme");
  });

  it("体験の外のページに出たら終わる", () => {
    expect(stepAfterMove("talk", "/about", info)).toBeNull();
    expect(stepAfterMove("done", "/top", info)).toBeNull();
    expect(
      stepAfterMove("explain", "/themes/R/questions/S", {
        ...info,
        sample: null,
      })
    ).toBeNull();
  });
});

describe("placeBubble", () => {
  const phone = { left: 0, top: 0, width: 390, height: 844 };
  const bubble = { width: 366, height: 160 };

  it("対象が無ければ真ん中に置く", () => {
    expect(placeBubble(null, bubble, phone)).toEqual({ left: 12, top: 342 });
  });

  it("下に入れば下、入らなければ上に置く", () => {
    const card = { left: 30, top: 200, width: 330, height: 250 };
    expect(placeBubble(card, bubble, phone).top).toBe(464);
    const button = { left: 0, top: 764, width: 390, height: 80 };
    expect(placeBubble(button, bubble, phone).top).toBe(590);
  });

  it("PC の右端のチャット欄では、その左に置く", () => {
    const pc = { left: 0, top: 0, width: 1440, height: 900 };
    const chat = { left: 960, top: 75, width: 480, height: 825 };
    const { left } = placeBubble(chat, bubble, pc);
    expect(left + bubble.width).toBeLessThan(chat.left);
  });

  it("キーボードが出て狭いときも、見えている範囲に収める", () => {
    const view = { left: 0, top: 336, width: 390, height: 508 };
    const sheet = { left: 0, top: 211, width: 390, height: 633 };
    const { top } = placeBubble(sheet, bubble, view);
    expect(top).toBeGreaterThanOrEqual(view.top);
    expect(top + bubble.height).toBeLessThanOrEqual(view.top + view.height);
  });

  it("キーボードが出ているときは、入力欄に重ねない", () => {
    const view = { left: 0, top: 315, width: 390, height: 498 };
    const sheet = { left: 0, top: 197, width: 390, height: 616 };
    const input = { left: 15, top: 653, width: 360, height: 100 };
    const { top } = placeBubble(sheet, bubble, view, true);
    expect(top).toBeGreaterThanOrEqual(view.top);
    expect(top + bubble.height).toBeLessThan(input.top);
  });
});

describe("getTutorialSeen", () => {
  afterEach(() => vi.unstubAllGlobals());
  const store = (value: string | null) =>
    vi.stubGlobal("localStorage", { getItem: () => value });

  it("はじめての人、前の内容で見た人、今の内容で見た人を分ける", () => {
    store(null);
    expect(getTutorialSeen()).toBe("never");
    store("1");
    expect(getTutorialSeen()).toBe("old");
    store("2");
    expect(getTutorialSeen()).toBe("latest");
  });

  it("保存できないブラウザには、案内を出さない", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
    });
    expect(getTutorialSeen()).toBe("latest");
  });
});
