import { describe, expect, it } from "vitest";
import { getWorldState } from "./vrcController.js";

function mockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: undefined,
    set(k, v) {
      this.headers[k] = v;
      return this;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  return res;
}

describe("GET /api/vrc/world-state controller", () => {
  it("returns mock data with ?mock=1 (no DB needed)", async () => {
    const res = mockRes();
    await getWorldState({ query: { mock: "1", count: "4" } }, res);
    expect(res.statusCode).toBe(200);
    expect(res.headers["Access-Control-Allow-Origin"]).toBe("*");
    expect(res.body.participants).toHaveLength(4);
    expect(res.body.keyIssues).toHaveLength(5);
    expect(res.body.axisLabels.xNegative).toBeTypeOf("string");
  });

  it("rejects malformed themeId", async () => {
    const res = mockRes();
    await getWorldState({ query: { themeId: "not-an-id" } }, res);
    expect(res.statusCode).toBe(400);
  });

  it("rejects array themeId (query injection)", async () => {
    const res = mockRes();
    await getWorldState({ query: { themeId: ["a", "b"] } }, res);
    expect(res.statusCode).toBe(400);
  });
});
