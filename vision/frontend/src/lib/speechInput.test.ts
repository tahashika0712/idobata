import { describe, expect, it } from "vitest";
import {
  type SpeechRecognitionConstructor,
  composeSpeechText,
  detectSpeechSupport,
  speechErrorMessage,
  splitTranscript,
} from "./speechInput";

const FakeRecognition = class {} as unknown as SpeechRecognitionConstructor;

function results(...items: [string, boolean][]) {
  const list = items.map(([transcript, isFinal]) => {
    const r = { isFinal, length: 1, 0: { transcript } };
    return r;
  });
  return Object.assign(list, { length: list.length });
}

describe("detectSpeechSupport", () => {
  it("uses the prefixed constructor when the standard one is missing", () => {
    const support = detectSpeechSupport({
      webkitSpeechRecognition: FakeRecognition,
      isSecureContext: true,
    });
    expect(support).toEqual({ supported: true, Recognition: FakeRecognition });
  });

  it("reports unsupported browsers", () => {
    const support = detectSpeechSupport({ isSecureContext: true });
    expect(support.supported).toBe(false);
  });

  it("refuses plain http pages, where the browser blocks the microphone", () => {
    const support = detectSpeechSupport({
      SpeechRecognition: FakeRecognition,
      isSecureContext: false,
    });
    expect(support).toEqual({
      supported: false,
      reason: "音声入力は https の URL で開いたときだけ使えます",
    });
  });
});

describe("splitTranscript", () => {
  it("separates finished phrases from the one still being recognised", () => {
    expect(
      splitTranscript(results(["住民の不安を", true], ["減らしたい", false]))
    ).toEqual({ final: "住民の不安を", interim: "減らしたい" });
  });
});

describe("composeSpeechText", () => {
  it("joins Japanese without a space", () => {
    expect(composeSpeechText("私は", "賛成です")).toBe("私は賛成です");
  });

  it("puts a space between two Latin words", () => {
    expect(composeSpeechText("I think", "AI helps")).toBe("I think AI helps");
  });

  it("handles an empty base or empty speech", () => {
    expect(composeSpeechText("", " こんにちは ")).toBe("こんにちは");
    expect(composeSpeechText("書きかけ  ", "")).toBe("書きかけ");
  });
});

describe("speechErrorMessage", () => {
  it("stays quiet when nothing was said or the user stopped it", () => {
    expect(speechErrorMessage("no-speech")).toBeNull();
    expect(speechErrorMessage("aborted")).toBeNull();
  });

  it("explains a blocked microphone", () => {
    expect(speechErrorMessage("not-allowed")).toContain(
      "マイクの使用が許可されていません"
    );
  });
});
