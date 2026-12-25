// 利用状況ダッシュボードのサーバー。compose.yml で 127.0.0.1 だけに公開する（インターネットには出さない）
import fs from "node:fs";
import http from "node:http";
import { MongoClient, ObjectId } from "mongodb";
import { parseJsonLine, toEvent, toRecord } from "./parse.js";
import { Store } from "./store.js";

const LOG = process.env.ACCESS_LOG ?? "/logs/access.log";
const TRUNCATE_AT = 5 * 1024 * 1024;
const CHUNK = 4 * 1024 * 1024;
const store = new Store(process.env.STATS_DB ?? "/data/stats.db");
if (!store.meta("since")) store.setMeta("since", Date.now());

// ---- アクセスログの取り込み ----
let ingestError = null;
function ingest() {
  try {
    if (!fs.existsSync(LOG)) throw new Error("アクセスログがまだありません");
    const fd = fs.openSync(LOG, "r+");
    try {
      for (;;) {
        const { size, ino, birthtimeMs } = fs.fstatSync(fd);
        const logId = `${ino}:${birthtimeMs}`;
        let offset = Number(store.meta("offset") ?? 0);
        // ログが作り直された（ボリュームを消した後の復元など）なら、最初から読む
        if (offset > size || (store.meta("logId") ?? logId) !== logId)
          offset = 0;
        if (store.meta("logId") !== logId)
          store.transaction(() => {
            store.setMeta("logId", logId);
            store.setMeta("offset", offset);
          });
        const buf = Buffer.alloc(Math.min(size - offset, CHUNK));
        const read = fs.readSync(fd, buf, 0, buf.length, offset);
        const end = buf.subarray(0, read).lastIndexOf(10) + 1;
        if (end > 0) {
          store.transaction(() => {
            for (const line of buf.toString("utf8", 0, end).split("\n")) {
              const r = line ? parseJsonLine(line) : null;
              store.add(toEvent(r));
              store.addRecord(toRecord(r));
            }
            store.trimRecords();
            store.setMeta("offset", offset + end);
          });
          if (offset + end < size) continue;
        }
        // 読み終えた生ログ（IP アドレスを含む）はためずに空にする。nginx は追記モードなのでそのまま書き続けられる
        if (size > TRUNCATE_AT && offset + end === fs.fstatSync(fd).size) {
          fs.ftruncateSync(fd, 0);
          store.setMeta("offset", 0);
        }
        break;
      }
    } finally {
      fs.closeSync(fd);
    }
    ingestError = null;
  } catch (e) {
    if (ingestError !== e.message) console.error("ingest:", e);
    ingestError = e.message;
  }
}
ingest();
setInterval(ingest, 2000);

// ---- いどばた本体の DB（読み取りのみ）と、トンネルの状態 ----
const mongo = new MongoClient(process.env.MONGODB_URI, {
  serverSelectionTimeoutMS: 3000,
});
const db = mongo.db();

function cached(ms, fn) {
  let at = 0;
  let value = null;
  let pending = null;
  return async () => {
    if (Date.now() - at < ms) return value;
    pending ??= fn()
      .then((v) => {
        value = v;
      })
      .catch((e) => {
        console.error(e.message);
        value = null;
      })
      .finally(() => {
        at = Date.now();
        pending = null;
      });
    await pending;
    return value;
  };
}

const overall = cached(30e3, async () => {
  const [messages] = await db
    .collection("chatthreads")
    .aggregate([
      { $unwind: "$messages" },
      { $match: { "messages.role": "user" } },
      {
        $group: {
          _id: null,
          messages: { $sum: 1 },
          users: { $addToSet: "$userId" },
        },
      },
      { $project: { messages: 1, chatters: { $size: "$users" } } },
    ])
    .toArray();
  const [problems, solutions, likes] = await Promise.all(
    // likes は、論点の「注目」だけを数える
    [["problems"], ["solutions"], ["likes", { targetType: "question" }]].map(
      ([c, q]) => db.collection(c).countDocuments(q)
    )
  );
  return {
    messages: messages?.messages ?? 0,
    chatters: messages?.chatters ?? 0,
    opinions: problems + solutions,
    likes,
  };
});

const tunnel = cached(5e3, async () => {
  try {
    const r = await fetch(process.env.TUNNEL_READY_URL, {
      signal: AbortSignal.timeout(2000),
    });
    return { up: (await r.json()).readyConnections > 0 };
  } catch {
    return { up: false };
  }
});

const names = new Map();
async function pageName(page) {
  const [type, id] = page.split(":");
  if (type === "top") return "トップページ";
  const hit = names.get(page);
  if (hit && Date.now() - hit.at < 300e3) return hit.name;
  const theme = type === "theme";
  const label = theme ? "テーマ" : "論点";
  try {
    const doc = await db
      .collection(theme ? "themes" : "sharpquestions")
      .findOne({ _id: new ObjectId(id) });
    const name = `${label}：${(theme ? doc?.title : doc?.questionText) ?? "（削除済み）"}`;
    names.set(page, { name, at: Date.now() });
    return name;
  } catch {
    return `${label}：（名前を取得できません）`;
  }
}

async function stats(range) {
  const now = Date.now();
  const period = store.period(range, now);
  const [total, tun, pages] = await Promise.all([
    overall(),
    tunnel(),
    Promise.all(
      period.pages.map(async (p) => ({ ...p, name: await pageName(p.page) }))
    ),
  ]);
  return {
    now,
    since: Number(store.meta("since")),
    ingestError,
    tunnel: tun,
    live: store.live(now),
    period: { ...period, pages },
    overall: total,
  };
}

// ---- HTTP ----
const HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy":
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
};
const FILES = {
  "/": ["index.html", "text/html"],
  "/app.js": ["app.js", "text/javascript"],
  "/style.css": ["style.css", "text/css"],
};
http
  .createServer(async (req, res) => {
    const send = (code, type, body) =>
      res
        .writeHead(code, {
          ...HEADERS,
          "Content-Type": `${type}; charset=utf-8`,
        })
        .end(body);
    try {
      // ほかのサイトが DNS を細工してこの画面を読み取るのを防ぐ
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? ""))
        return send(403, "text/plain", "forbidden");
      if (req.method !== "GET")
        return send(405, "text/plain", "method not allowed");
      const url = new URL(req.url, "http://localhost");
      if (url.pathname === "/healthz")
        return send(200, "text/plain", "idobata-stats");
      if (url.pathname === "/api/stats") {
        const range = url.searchParams.get("range") ?? "day";
        if (!["day", "week", "month"].includes(range))
          return send(400, "text/plain", "bad range");
        return send(
          200,
          "application/json",
          JSON.stringify(await stats(range))
        );
      }
      const file = FILES[url.pathname];
      if (!file) return send(404, "text/plain", "not found");
      send(
        200,
        file[1],
        fs.readFileSync(new URL(`./public/${file[0]}`, import.meta.url))
      );
    } catch (e) {
      console.error(e);
      send(500, "text/plain", "error");
    }
  })
  .listen(8082, () => console.log("listening on 8082"));

process.on("SIGTERM", () => process.exit(0));
