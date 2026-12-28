import assert from "node:assert/strict";
import test from "node:test";
import { parseJsonLine, toEvent, toRecord } from "./parse.js";
import { Store } from "./store.js";

const UA = "Mozilla/5.0 (iPhone) Safari/604.1";
const T = "6b24334ded0ef2ceaf666fa7";
const line = (o) =>
  JSON.stringify({
    t: "1798000000.123",
    port: "80",
    ip: "203.0.113.5",
    m: "GET",
    u: "/",
    uid: "",
    s: "200",
    ua: UA,
    ...o,
  });
const ev = (o) => toEvent(parseJsonLine(line(o)));

test("数えるもの・数えないもの", () => {
  assert.equal(ev({ u: "/api/top-page-data", s: "304" }).page, "top");
  assert.equal(ev({ u: `/api/themes/${T}/detail` }).page, `theme:${T}`);
  assert.equal(
    ev({ u: `/api/themes/${T}/questions/${T}/details` }).page,
    `question:${T}`
  );
  assert.equal(
    ev({ m: "POST", u: `/api/themes/${T}/chat/messages` }).kind,
    "chat"
  );
  assert.equal(
    ev({ m: "POST", u: `/api/themes/${T}/chat/messages`, s: "429" }).kind,
    "chatfail"
  );
  const practice = "/api/themes/7475746f7269616c00000001";
  // 練習の発言は、本物のチャットと分ける。始めた合図は、成功したときだけ数える
  const said = { m: "POST", u: `${practice}/chat/messages` };
  assert.equal(ev(said).kind, "tutorialchat");
  assert.equal(ev({ ...said, s: "500" }), null);
  assert.equal(ev({ u: "/api/tutorial" }).kind, "tutorial");
  assert.equal(ev({ u: "/api/tutorial", s: "500" }), null);
  assert.equal(ev({ u: `${practice}/detail` }).kind, "view");
  const top = { u: "/api/top-page-data" };
  assert.equal(ev({ ...top, ip: "" }), null);
  assert.equal(ev({ ...top, port: "81" }), null);
  assert.equal(ev({ ...top, ns: "1" }), null); // 動作確認
  assert.equal(ev({ ...top, ns: "" }).kind, "view");
  assert.equal(ev({ ...top, ua: "curl/8" }), null);
  assert.equal(
    ev({ ...top, ua: "Mozilla/5.0 (compatible; Googlebot/2.1)" }),
    null
  );
  assert.equal(ev({ u: "/assets/a.js" }), null);
  assert.equal(parseJsonLine("broken"), null);
});

test("人数の数え方と集計", () => {
  const s = new Store(":memory:");
  const now = Date.UTC(2026, 11, 24, 3, 30); // 日本時間 12:30
  s.setMeta("since", now - 86400e3);
  const c = { client: "ip|ua", userId: "", page: "" };
  s.add({ ...c, ts: now - 3000, kind: "view", page: "top" }); // ID が分かる前
  s.add({ ...c, ts: now - 2000, kind: "visit", userId: "A" });
  s.add({ ...c, ts: now - 1500, kind: "view", page: "top" }); // 二重読み込み
  s.add({ ...c, ts: now - 1000, kind: "visit", userId: "B" }); // 同じ回線・同じ機種の別の人
  s.add({ ...c, ts: now - 500, kind: "chat" });
  s.add({
    ...c,
    ts: now - 13 * 3600e3,
    client: "x|y",
    kind: "visit",
    userId: "C",
  }); // 前日 23:30
  assert.equal(s.live(now).active, 2);
  assert.equal(s.live(now).series.at(-1).views, 0);
  assert.equal(s.live(now).series.at(-2).views, 1);
  const w = s.period("week", now);
  assert.equal(w.totals.visitors, 3);
  assert.equal(w.totals.views, 1);
  assert.equal(w.totals.chats, 1);
  assert.deepEqual(
    w.series.slice(-2).map((x) => x.visitors),
    [1, 2]
  );
  assert.equal(w.previous, null);
  assert.equal(s.period("day", now).series.length, 24);
  s.setMeta("since", 0);
  assert.equal(s.period("month", now).previous.visitors, 0);
});

test("初めての人は、最初に来た日だけに数える", () => {
  const s = new Store(":memory:");
  const DAY = 86400e3;
  const now = Date.UTC(2026, 11, 24, 3, 30);
  s.setMeta("since", 0);
  const visit = (userId, daysAgo) =>
    s.add({
      ts: now - daysAgo * DAY,
      client: userId,
      userId,
      page: "",
      kind: "visit",
    });
  visit("前から来ている人", 10);
  visit("おととい初めて来た人", 2);
  visit("おととい初めて来た人", 0);
  visit("前から来ている人", 0);
  visit("今日初めて来た人", 0);
  const w = s.period("week", now);
  assert.equal(w.totals.visitors, 3);
  assert.equal(w.totals.newVisitors, 2);
  assert.equal(w.previous.newVisitors, 1);
  assert.deepEqual(
    w.series.slice(-3).map((x) => [x.visitors, x.newVisitors]),
    [
      [1, 1],
      [0, 0],
      [3, 1],
    ]
  );
  assert.equal(s.period("day", now).totals.newVisitors, 1);
});

test("チュートリアルは、本物のチャットと分けて数える", () => {
  const s = new Store(":memory:");
  const now = Date.UTC(2026, 11, 24, 3, 30);
  const add = (userId, kind, ago) =>
    s.add({ ts: now - ago, client: userId, userId, page: "", kind });
  add("A", "tutorial", 9000);
  add("A", "tutorial", 8000); // 同じ人がやり直した
  add("A", "tutorialchat", 7000);
  add("A", "tutorialchat", 6000);
  add("B", "tutorial", 5000);
  add("B", "chat", 4000);
  const { totals: t } = s.period("day", now);
  assert.deepEqual(
    [t.tutorialStarters, t.tutorialChatters, t.tutorialChats],
    [2, 1, 2]
  );
  assert.deepEqual([t.chatters, t.chats], [1, 1]);
});

test("ボットとエラーの記録", () => {
  const rec = (o) => toRecord(parseJsonLine(line(o)));
  assert.equal(rec({}), null);
  assert.equal(rec({ s: "500", ip: "" }), null);
  assert.deepEqual(
    [rec({ ua: "Googlebot/2.1" }).kind, rec({ ua: "" }).kind],
    ["bot", "bot"]
  );
  const e = rec({
    s: "502",
    port: "81",
    u: "/api/users/0a0a0a0a-0000-4000-8000-000000000001",
  });
  assert.deepEqual(
    [e.kind, e.site, e.status, e.path],
    ["error", "admin", 502, "/api/users/:uid"]
  );
  const s = new Store(":memory:");
  for (let i = 0; i < 5; i++) s.addRecord(e);
  s.trimRecords(3);
  const rows = s.db.prepare("SELECT * FROM records").all();
  assert.equal(rows.length, 3);
  assert.ok(!JSON.stringify(rows).includes("203.0.113.5"));
  assert.equal(s.totals(0, 9e15).visitors, 0);
});
