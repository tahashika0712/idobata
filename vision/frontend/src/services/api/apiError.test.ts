import { describe, expect, it } from "vitest";
import {
  ApiError,
  ApiErrorType,
  chatSendErrorText,
  errorCodeOf,
} from "./apiError";

const response = (status: number) => ({ status }) as Response;

describe("rate limited responses", () => {
  it("uses the server's message for 429", () => {
    const error = ApiError.fromHttpError(response(429), {
      error: "メッセージの送信が多すぎます。しばらく待ってから送ってください。",
    });
    expect(error.type).toBe(ApiErrorType.RATE_LIMITED);
    expect(chatSendErrorText(error)).toContain(
      "メッセージの送信が多すぎます。しばらく待ってから送ってください。"
    );
  });

  it("has a fallback message for 429 without a body", () => {
    const error = ApiError.fromHttpError(response(429));
    expect(chatSendErrorText(error)).toMatch(/待って/);
  });
});

describe("error codes", () => {
  it.each([
    [ApiError.fromHttpError(response(500), { code: "A1" }), "A1"],
    [ApiError.fromHttpError(response(429), { error: "x", code: "L2" }), "L2"],
    [ApiError.fromHttpError(response(502)), "S2"],
    [ApiError.fromHttpError(response(530)), "S2"],
    [ApiError.fromTimeoutError(), "N2"],
    [ApiError.fromNetworkError(new TypeError("Failed to fetch")), "N1"],
    [ApiError.fromUnknownError(new TypeError("Load failed")), "N1"],
  ])("shows the code", (error, code) => {
    expect(errorCodeOf(error)).toBe(code);
    expect(chatSendErrorText(error)).toContain(`（エラーコード：${code}）`);
  });
});
