const $ = (id) => document.getElementById(id);
const num = (n) => n.toLocaleString("ja-JP");
const fmt = (o) =>
  new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", ...o });
const time = fmt({ hour: "2-digit", minute: "2-digit" });
const clock = fmt({ hour: "2-digit", minute: "2-digit", second: "2-digit" });
const date = fmt({ month: "numeric", day: "numeric" });
const dateW = fmt({ month: "numeric", day: "numeric", weekday: "short" });
const dateTime = fmt({
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

// 管理画面の「利用状況」に埋め込まれているとき（gateway の /stats/ 経由。ログインの通行証が要る）
const embedded = window !== window.parent;
document.documentElement.classList.toggle("embed", embedded);

let range = "day";
try {
  range = localStorage.getItem("range") ?? "day";
} catch {}
if (!["day", "week", "month"].includes(range)) range = "day";

function el(tag, attrs = {}, ...children) {
  const svg = ["svg", "g", "rect", "path", "line", "text"].includes(tag);
  const e = svg
    ? document.createElementNS("http://www.w3.org/2000/svg", tag)
    : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...children);
  return e;
}

function showTip(x, y, value, label) {
  const tip = $("tip");
  tip.replaceChildren(el("b", {}, value), label);
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  tip.style.left = `${Math.max(4, Math.min(x + 12, innerWidth - r.width - 4))}px`;
  tip.style.top = `${Math.max(4, y - r.height - 10)}px`;
}
const hideTip = () => {
  $("tip").hidden = true;
};

// 1・2・5 刻みで、目盛りが整数になる上限を選ぶ
function scale(max) {
  if (max <= 4) return { top: 4, step: max <= 2 ? 2 : 1 };
  const raw = max / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw);
  return { top: Math.ceil(max / step) * step, step };
}

const drawn = new Map();
function chart(id, opts) {
  const box = $(id);
  const W = box.clientWidth;
  const key = JSON.stringify([W, opts.points, opts.since]);
  if (!W || drawn.get(id) === key) return; // 変化がなければ描き直さない（ホバー表示を保つ）
  drawn.set(id, key);
  const { points, color, unit, label, axis, every, since, size } = opts;
  const H = 180;
  const L = 34;
  const R = 6;
  const T = 10;
  const B = 22;
  const { top, step } = scale(Math.max(...points.map((p) => p.v)));
  const y = (v) => T + (H - T - B) * (1 - v / top);
  const slot = (W - L - R) / points.length;
  const bw = Math.max(2, Math.min(24, slot - 2));
  const svg = el("svg", {
    viewBox: `0 0 ${W} ${H}`,
    role: "group",
    "aria-label": opts.title,
  });
  for (let v = 0; v <= top; v += step) {
    svg.append(
      el("line", {
        x1: L,
        x2: W - R,
        y1: y(v),
        y2: y(v),
        stroke: v ? "var(--grid)" : "var(--axis)",
      }),
      el("text", { x: L - 6, y: y(v) + 4, "text-anchor": "end" }, num(v))
    );
  }
  points.forEach((p, i) => {
    const x = L + slot * i;
    const before = p.t + size <= since;
    const g = el("g", { class: "b" });
    const hit = el("rect", {
      class: "hit",
      x,
      y: T,
      width: slot,
      height: H - T - B,
      tabindex: 0,
      role: "img",
      "aria-label": `${label(p.t)} ${before ? "計測前" : num(p.v) + unit}`,
    });
    g.append(hit);
    if (p.v > 0) {
      const bx = x + (slot - bw) / 2;
      const h = y(0) - y(p.v);
      const r = Math.min(4, bw / 2, h);
      g.append(
        el("path", {
          class: "bar",
          fill: color,
          "pointer-events": "none",
          d: `M${bx} ${y(0)}v${-(h - r)}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}v${h - r}z`,
        })
      );
    }
    const show = (cx, cy) =>
      showTip(cx, cy, before ? "計測前" : `${num(p.v)}${unit}`, label(p.t));
    hit.addEventListener("pointermove", (e) => show(e.clientX, e.clientY));
    hit.addEventListener("pointerleave", hideTip);
    hit.addEventListener("focus", () => {
      const b = hit.getBoundingClientRect();
      show(b.left + b.width / 2, b.top + 20);
    });
    hit.addEventListener("blur", hideTip);
    svg.append(g);
    if ((points.length - 1 - i) % every === 0)
      svg.append(
        el(
          "text",
          {
            x: x + slot / 2,
            y: H - 6,
            "text-anchor":
              i === points.length - 1 && slot < 30 ? "end" : "middle",
          },
          axis(p.t)
        )
      );
  });
  box.replaceChildren(svg);
}

function tile(label, value, note) {
  return el(
    "div",
    { class: "card" },
    el("div", { class: "label" }, label),
    el("div", { class: "value" }, value),
    el("div", { class: "muted" }, note ?? "")
  );
}

function delta(now, before) {
  if (before === undefined) return "";
  const d = now - before;
  return `前の期間より ${d > 0 ? "+" : d < 0 ? "−" : "±"}${num(Math.abs(d))}`;
}

function rows(table, list) {
  $(table).tBodies[0].replaceChildren(
    ...list.map((cells) =>
      el("tr", {}, ...cells.map((c, i) => el("td", i ? { class: "n" } : {}, c)))
    )
  );
}

let last = null;
function render(s) {
  last = s;
  $("tunnel").textContent = s.tunnel?.up
    ? "インターネットに公開中"
    : "公開停止中（トンネル未接続）";
  $("tunnel").classList.toggle("up", !!s.tunnel?.up);
  $("updated").textContent = `${clock.format(s.now)} 更新`;
  $("active").textContent = num(s.live.active);
  $("visitorsHour").textContent = `${num(s.live.visitorsHour)}人`;
  $("chatsHour").textContent = `${num(s.live.chatsHour)}件`;
  $("views30").textContent = `${num(s.live.views30)}回`;
  $("since").textContent = `${dateTime.format(s.since)} から計測しています。`;
  chart("c-live", {
    title: "直近30分のページ表示",
    points: s.live.series.map((p) => ({ t: p.t, v: p.views })),
    color: "var(--views)",
    unit: "回",
    label: (t) => time.format(t),
    axis: (t) => time.format(t),
    every: 5,
    since: s.since,
    size: 60e3,
  });

  const { totals: t, previous, series, size, from } = s.period;
  const p = previous ?? {};
  $("span").textContent =
    range === "day"
      ? `${dateTime.format(from)} から今まで（1時間ごと）`
      : `${dateW.format(from)} から今日まで（1日ごと）`;
  $("tiles").replaceChildren(
    tile("訪問者", `${num(t.visitors)}人`, delta(t.visitors, p.visitors)),
    tile(
      "初めての人",
      `${num(t.newVisitors)}人`,
      delta(t.newVisitors, p.newVisitors)
    ),
    tile("ページ表示", `${num(t.views)}回`, delta(t.views, p.views)),
    tile(
      "チャットした人",
      `${num(t.chatters)}人`,
      delta(t.chatters, p.chatters)
    ),
    tile(
      "チャット送信",
      `${num(t.chats)}件`,
      [
        delta(t.chats, p.chats),
        t.chatFails ? `送信失敗 ${num(t.chatFails)}件` : "",
      ]
        .filter(Boolean)
        .join("・")
    )
  );
  $("tutorial").replaceChildren(
    ...[
      ["始めた人", "tutorialStarters", "人"],
      ["AI と話した人", "tutorialChatters", "人"],
      ["送ったチャット", "tutorialChats", "件"],
    ].map(([l, k, u]) => tile(l, `${num(t[k])}${u}`, delta(t[k], p[k])))
  );
  const label =
    range === "day"
      ? (x) => `${date.format(x)} ${time.format(x)}〜${time.format(x + size)}`
      : (x) => dateW.format(x);
  const axis = range === "day" ? (x) => time.format(x) : (x) => date.format(x);
  const every = { day: 6, week: 1, month: 7 }[range];
  for (const [k, title, unit] of [
    ["visitors", "訪問者", "人"],
    ["views", "ページ表示", "回"],
    ["chats", "チャット送信", "件"],
  ]) {
    chart(`c-${k}`, {
      title,
      points: series.map((x) => ({ t: x.t, v: x[k] })),
      color: `var(--${k})`,
      unit,
      label,
      axis,
      every,
      since: s.since,
      size,
    });
  }
  rows(
    "pages",
    s.period.pages.length
      ? s.period.pages.map((x) => [x.name, num(x.views), num(x.visitors)])
      : [["この期間の表示はまだありません", "", ""]]
  );
  rows(
    "table",
    series
      .toReversed()
      .map((x) => [
        label(x.t),
        ...(x.t + size <= s.since
          ? ["計測前", "計測前", "計測前", "計測前"]
          : [num(x.visitors), num(x.newVisitors), num(x.views), num(x.chats)]),
      ])
  );

  const o = s.overall;
  $("overall").replaceChildren(
    ...[
      ["チャットした人", o?.chatters, "人"],
      ["チャット送信", o?.messages, "件"],
      ["集まった課題・解決策", o?.opinions, "件"],
      ["注目", o?.likes, "件"],
    ].map(([l, v, u]) =>
      tile(l, v === undefined ? "取得できません" : `${num(v)}${u}`)
    )
  );
}

let seq = 0;
let timer;
async function refresh() {
  clearTimeout(timer);
  const my = ++seq;
  try {
    const token = embedded && localStorage.getItem("auth_token");
    const r = await fetch(`api/stats?range=${range}`, {
      signal: AbortSignal.timeout(10000),
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!r.ok) throw Object.assign(new Error(r.status), { status: r.status });
    const s = await r.json();
    if (my !== seq) return;
    render(s);
    $("alert").hidden = !s.ingestError;
    $("alert").textContent = s.ingestError
      ? `アクセスログを読み取れていません：${s.ingestError}`
      : "";
  } catch (e) {
    if (my !== seq) return;
    console.error(e);
    $("alert").hidden = false;
    $("alert").textContent =
      e.status === 401
        ? "ログインの期限が切れました。ログアウトして、もう一度ログインしてください。"
        : "集計サーバーにつながりません。表示中の数字は最新ではありません。Docker Desktop が動いているか確認してください。";
  }
  $("period").classList.remove("loading");
  timer = setTimeout(refresh, 5000);
}

function select(r) {
  range = r;
  try {
    localStorage.setItem("range", r);
  } catch {}
  for (const b of document.querySelectorAll("[data-range]"))
    b.setAttribute("aria-pressed", b.dataset.range === r);
  $("period").classList.add("loading");
  refresh();
}
for (const b of document.querySelectorAll("[data-range]"))
  b.addEventListener("click", () => select(b.dataset.range));
addEventListener("resize", () => last && render(last));
document.addEventListener(
  "visibilitychange",
  () => document.hidden || refresh()
);
select(range);
