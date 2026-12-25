import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const profile = {
  chatPerIpPerMinute: 3,
  chatPerUserPerMinute: 2,
  heavyPerIpPerHour: 0,
  heavyPerUserPerHour: 0,
  heavyBlockMinutes: 30,
  topPageCacheSeconds: 30,
};
vi.mock("../services/accessSettings.js", () => ({
  getActiveProfile: async () => profile,
}));

const {
  blockedLastHour,
  chatRateLimit,
  lineKey,
  releaseAll,
  resetAccessControl,
  sharedResponse,
  stoppedNow,
} = await import("./accessControl.js");

const makeRes = () => {
  const res = { statusCode: 200, headers: {} };
  res.status = (c) => {
    res.statusCode = c;
    return res;
  };
  res.set = (k, v) => {
    res.headers[k] = v;
    return res;
  };
  res.type = () => res;
  res.json = (b) => {
    res.body = b;
    return res;
  };
  res.send = (b) => {
    res.body = b;
    return res;
  };
  return res;
};
const post = async (userId, ip) => {
  const res = makeRes();
  const next = vi.fn();
  await chatRateLimit(
    { method: "POST", body: { userId }, get: () => ip },
    res,
    next
  );
  return next.mock.calls.length === 1 ? 200 : res.statusCode;
};

describe("chatRateLimit", () => {
  beforeEach(() => {
    vi.useRealTimers();
    resetAccessControl();
  });

  it("limits one person", async () => {
    expect([await post("a", "1.1.1.1"), await post("a", "1.1.1.1")]).toEqual([
      200, 200,
    ]);
    expect(await post("a", "1.1.1.1")).toBe(429);
    expect(blockedLastHour()).toBe(1);
  });

  it("limits one line across people, and leaves other lines alone", async () => {
    for (const u of ["a", "b", "c"]) expect(await post(u, "1.1.1.1")).toBe(200);
    expect(await post("d", "1.1.1.1")).toBe(429);
    expect(await post("e", "2.2.2.2")).toBe(200);
  });

  it("does not apply the line limit without the Cloudflare header", async () => {
    for (const u of ["a", "b", "c", "d", "e"])
      expect(await post(u, undefined)).toBe(200);
  });

  it("allows again after one minute", async () => {
    vi.useFakeTimers();
    await post("a", "1.1.1.1");
    await post("a", "1.1.1.1");
    expect(await post("a", "1.1.1.1")).toBe(429);
    vi.advanceTimersByTime(60000);
    expect(await post("a", "1.1.1.1")).toBe(200);
  });

  it("treats 0 as no limit", async () => {
    profile.chatPerUserPerMinute = 0;
    profile.chatPerIpPerMinute = 0;
    for (let i = 0; i < 20; i++) expect(await post("a", "1.1.1.1")).toBe(200);
    profile.chatPerUserPerMinute = 2;
    profile.chatPerIpPerMinute = 3;
  });

  it("never limits reading", async () => {
    const next = vi.fn();
    for (let i = 0; i < 10; i++)
      await chatRateLimit({ method: "GET" }, makeRes(), next);
    expect(next).toHaveBeenCalledTimes(10);
  });

  it("groups IPv6 addresses by /64", () => {
    expect(lineKey("2001:db8:1:2:3:4:5:6")).toBe("2001:db8:1:2");
    expect(lineKey("2001:db8:1:2::9")).toBe("2001:db8:1:2");
    expect(lineKey("2001:db8::1")).toBe("2001:db8:0:0");
    expect(lineKey("203.0.113.5")).toBe("203.0.113.5");
  });
});

describe("second stage", () => {
  const original = { ...profile };
  beforeEach(() => {
    resetAccessControl();
    vi.useFakeTimers();
    Object.assign(profile, original, {
      chatPerIpPerMinute: 0,
      chatPerUserPerMinute: 0,
      heavyPerUserPerHour: 3,
      heavyPerIpPerHour: 5,
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    Object.assign(profile, original);
  });

  it("stops a heavy sender for the set time, then starts counting afresh", async () => {
    for (let i = 0; i < 3; i++) expect(await post("a", "1.1.1.1")).toBe(200);
    expect(await post("a", "1.1.1.1")).toBe(429);
    expect(stoppedNow()).toEqual({ users: 1, lines: 0 });
    expect(await post("b", "1.1.1.1")).toBe(200);
    vi.advanceTimersByTime(29 * 60000);
    expect(await post("a", "9.9.9.9")).toBe(429); // retrying does not matter, still stopped
    vi.advanceTimersByTime(60000);
    expect(await post("a", "9.9.9.9")).toBe(200);
    expect(stoppedNow()).toEqual({ users: 0, lines: 0 });
  });

  it("stops a line even when the sender keeps changing identity", async () => {
    for (let i = 0; i < 5; i++)
      expect(await post(`x${i}`, "1.1.1.1")).toBe(200);
    expect(await post("x9", "1.1.1.1")).toBe(429);
    expect(stoppedNow()).toEqual({ users: 0, lines: 1 });
    expect(await post("x9", "2.2.2.2")).toBe(200);
  });

  it("forgets sends older than an hour", async () => {
    for (let i = 0; i < 3; i++) await post("a", undefined);
    vi.advanceTimersByTime(60 * 60000);
    expect(await post("a", undefined)).toBe(200);
  });

  it("can be released by hand or by turning it off", async () => {
    for (let i = 0; i < 4; i++) await post("a", undefined);
    expect(await post("a", undefined)).toBe(429);
    releaseAll();
    expect(await post("a", undefined)).toBe(200);
    for (let i = 0; i < 3; i++) await post("a", undefined);
    expect(await post("a", undefined)).toBe(429);
    profile.heavyPerUserPerHour = 0;
    expect(await post("a", undefined)).toBe(200);
  });
});

describe("sharedResponse", () => {
  const run = async (mw, handler) => {
    const res = makeRes();
    await mw({ method: "GET" }, res, () => handler(res));
    return res;
  };

  it("computes once for simultaneous and following visitors", async () => {
    const mw = sharedResponse();
    const handler = vi.fn(async (res) => {
      await new Promise((r) => setTimeout(r, 20));
      res.json({ n: 1 });
    });
    const all = await Promise.all([1, 2, 3].map(() => run(mw, handler)));
    all.push(await run(mw, handler));
    expect(handler).toHaveBeenCalledTimes(1);
    for (const r of all) expect(r.body).toBe('{"n":1}');
  });

  it("does not keep errors", async () => {
    const mw = sharedResponse();
    await run(mw, (res) => res.status(500).json({ message: "x" }));
    const ok = await run(mw, (res) => res.json({ n: 2 }));
    expect(ok.body).toBe('{"n":2}');
  });
});
