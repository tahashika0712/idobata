// イベントの保存と集計（SQLite）。IP アドレスや端末 ID は元に戻せないハッシュにしてから保存する
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { hash } from "./parse.js";

const HOUR = 3600e3;
const DAY = 24 * HOUR;
const JST = 9 * HOUR;
const VIEW_DEDUPE = 10e3; // 同じ人が同じページを続けて読み込んだ分は 1 回と数える
const CLIENT_TTL = 12 * HOUR;
const MAX_RECORDS = 500_000; // ボットの大量アクセスで際限なく増えないよう、古いものから消す

export class Store {
  constructor(file) {
    const db = new DatabaseSync(file);
    this.db = db;
    db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS events (ts INTEGER NOT NULL, visitor TEXT NOT NULL, kind TEXT NOT NULL, page TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS events_ts ON events (ts);
      CREATE INDEX IF NOT EXISTS events_visitor ON events (visitor, ts);
      CREATE TABLE IF NOT EXISTS clients (client TEXT PRIMARY KEY, visitor TEXT NOT NULL, ts INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS records (
        id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, kind TEXT NOT NULL, site TEXT NOT NULL, method TEXT NOT NULL,
        path TEXT NOT NULL, status INTEGER NOT NULL, ua TEXT NOT NULL, client TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS records_ts ON records (ts);
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
    this.q = {
      getMeta: db.prepare("SELECT value FROM meta WHERE key = ?"),
      setMeta: db.prepare(
        "INSERT INTO meta VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
      ),
      client: db.prepare("SELECT visitor, ts FROM clients WHERE client = ?"),
      setClient: db.prepare(
        "INSERT INTO clients VALUES (?, ?, ?) ON CONFLICT(client) DO UPDATE SET visitor = excluded.visitor, ts = excluded.ts"
      ),
      adopt: db.prepare(
        "UPDATE events SET visitor = ? WHERE visitor = ? AND ts >= ?"
      ),
      dup: db.prepare(
        "SELECT 1 FROM events WHERE visitor = ? AND ts > ? AND ts <= ? AND kind = 'view' AND page = ? LIMIT 1"
      ),
      insert: db.prepare("INSERT INTO events VALUES (?, ?, ?, ?)"),
      record: db.prepare(
        "INSERT INTO records (ts, kind, site, method, path, status, ua, client) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
      ),
      trim: db.prepare(
        "DELETE FROM records WHERE id <= (SELECT MAX(id) FROM records) - ?"
      ),
    };
    if (!this.meta("salt"))
      this.setMeta("salt", randomBytes(32).toString("hex"));
    this.salt = this.meta("salt");
  }

  meta(key) {
    return this.q.getMeta.get(key)?.value;
  }
  setMeta(key, value) {
    this.q.setMeta.run(key, String(value));
  }

  transaction(fn) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      fn();
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  add(ev) {
    if (!ev) return;
    const client = hash(this.salt, ev.client);
    const anon = `a:${client}`;
    const known = this.q.client.get(client);
    let visitor;
    if (ev.userId) {
      visitor = `u:${hash(this.salt, ev.userId)}`;
      // 端末 ID が分かる前に届いた分を、同じ人のものとしてまとめる
      if (known?.visitor === anon)
        this.q.adopt.run(visitor, anon, ev.ts - 60e3);
    } else {
      visitor = known && ev.ts - known.ts < CLIENT_TTL ? known.visitor : anon;
    }
    this.q.setClient.run(client, visitor, ev.ts);
    if (
      ev.kind === "view" &&
      this.q.dup.get(visitor, ev.ts - VIEW_DEDUPE, ev.ts, ev.page)
    )
      return;
    this.q.insert.run(ev.ts, visitor, ev.kind, ev.page);
  }

  addRecord(r) {
    if (r)
      this.q.record.run(
        r.ts,
        r.kind,
        r.site,
        r.method,
        r.path,
        r.status,
        r.ua,
        hash(this.salt, r.client)
      );
  }
  trimRecords(max = MAX_RECORDS) {
    this.q.trim.run(max);
  }

  totals(from, to) {
    return this.db
      .prepare(
        `SELECT COUNT(DISTINCT visitor) visitors,
                COALESCE(SUM(kind = 'view'), 0) views,
                COUNT(DISTINCT CASE WHEN kind = 'chat' THEN visitor END) chatters,
                COALESCE(SUM(kind = 'chat'), 0) chats,
                COALESCE(SUM(kind = 'chatfail'), 0) chatFails,
                COALESCE(SUM(kind = 'like'), 0) likes,
                COUNT(DISTINCT CASE WHEN kind = 'tutorial' THEN visitor END) tutorialStarters,
                COUNT(DISTINCT CASE WHEN kind = 'tutorialchat' THEN visitor END) tutorialChatters,
                COALESCE(SUM(kind = 'tutorialchat'), 0) tutorialChats
           FROM events WHERE ts >= ? AND ts < ?`
      )
      .get(from, to);
  }

  /** 初めて来た時刻（記録に残っている一番古いもの）がこの期間に入る人を、size ごとに数える */
  newVisitors(from, size, count) {
    const rows = this.db
      .prepare(
        `SELECT CAST((first - ?) / ? AS INTEGER) b, COUNT(*) n
           FROM (SELECT MIN(ts) first FROM events GROUP BY visitor)
          WHERE first >= ? AND first < ? GROUP BY b`
      )
      .all(from, size, from, from + size * count);
    const by = new Map(rows.map((r) => [r.b, r.n]));
    return Array.from({ length: count }, (_, i) => by.get(i) ?? 0);
  }

  series(from, size, count) {
    const rows = this.db
      .prepare(
        `SELECT CAST((ts - ?) / ? AS INTEGER) b, COUNT(DISTINCT visitor) visitors,
                SUM(kind = 'view') views, SUM(kind = 'chat') chats
           FROM events WHERE ts >= ? AND ts < ? GROUP BY b`
      )
      .all(from, size, from, from + size * count);
    const by = new Map(rows.map((r) => [r.b, r]));
    return Array.from({ length: count }, (_, i) => {
      const r = by.get(i);
      return {
        t: from + i * size,
        visitors: r?.visitors ?? 0,
        views: r?.views ?? 0,
        chats: r?.chats ?? 0,
      };
    });
  }

  live(now) {
    const minute = 60e3;
    const from = Math.floor(now / minute) * minute - 29 * minute;
    const hour = this.totals(now - HOUR, now + 1);
    return {
      active: this.totals(now - 5 * minute, now + 1).visitors,
      views30: this.totals(from, now + 1).views,
      visitorsHour: hour.visitors,
      chatsHour: hour.chats,
      series: this.series(from, minute, 30),
    };
  }

  period(range, now) {
    const size = range === "day" ? HOUR : DAY;
    const count = { day: 24, week: 7, month: 30 }[range];
    const offset = range === "day" ? 0 : JST; // 日の区切りは日本時間の 0 時
    const from =
      Math.floor((now + offset) / size) * size - offset - (count - 1) * size;
    const span = count * size;
    const since = Number(this.meta("since") ?? now);
    const fresh = this.newVisitors(from, size, count);
    const withNew = (totals, newVisitors) => ({ ...totals, newVisitors });
    return {
      from,
      size,
      totals: withNew(
        this.totals(from, now + 1),
        fresh.reduce((a, b) => a + b, 0)
      ),
      // 比較対象の期間をまるごと計測できているときだけ、前の期間の同じ時点までと比べる
      previous:
        since <= from - span
          ? withNew(
              this.totals(from - span, now - span + 1),
              this.newVisitors(from - span, now - from + 1, 1)[0]
            )
          : null,
      series: this.series(from, size, count).map((x, i) => ({
        ...x,
        newVisitors: fresh[i],
      })),
      pages: this.db
        .prepare(
          `SELECT page, COUNT(*) views, COUNT(DISTINCT visitor) visitors FROM events
            WHERE kind = 'view' AND ts >= ? AND ts <= ? GROUP BY page ORDER BY views DESC, page LIMIT 10`
        )
        .all(from, now),
    };
  }
}
