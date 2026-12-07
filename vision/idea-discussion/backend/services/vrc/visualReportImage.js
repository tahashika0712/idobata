// いどばたのビジュアルレポート（HTML）を VRChat で表示できる PNG に変換して配信する。
// 実際の描画は内部サービス vrc-renderer（Headless Chromium）が行う。
import { truncate } from "./vrcConfig.js";

export const VISUAL_REPORT_ROTATE_MS = 30_000;
const IMAGE_CACHE_TTL_MS = 10 * 60_000;
const PLACEHOLDER_CACHE_TTL_MS = 30_000;
const RENDER_TIMEOUT_MS = 45_000;

/** 表示順（支持数の多い問い順）に並んだレポートから、今の時間帯に出す1件を選ぶ */
export function pickRotation(count, nowMs = Date.now(), periodMs = VISUAL_REPORT_ROTATE_MS) {
  if (count <= 0) return -1;
  return Math.floor(nowMs / periodMs) % count;
}

export function buildPlaceholderHtml(message) {
  const safe = String(message)
    .replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c])
    .replace(/\n/g, "<br>");
  return `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Zen+Maru+Gothic:wght@700&display=block">
<style>body{margin:0;padding:2px;font-family:"Zen Maru Gothic",sans-serif;background:#fff}
.c{margin:40px 16px;padding:32px 20px;border-radius:16px;background:#f1f5f9;color:#334155;text-align:center;font-size:18px;line-height:1.7}</style>
</head><body><div class="c">${safe}</div></body></html>`;
}

export const MOCK_VISUAL_REPORT_HTML = `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Zen+Maru+Gothic:wght@500;700&display=block">
<style>
body{margin:0;padding:2px;font-family:"Zen Maru Gothic",sans-serif;background:#f8fafc;color:#334155}
.w{width:375px;margin:0 auto}.card{background:#fff;border-radius:16px;box-shadow:0 1px 4px rgba(0,0,0,.08);margin:12px 8px;padding:16px}
h1{font-size:20px;margin:16px 12px;background:linear-gradient(90deg,#2563eb,#7c3aed);-webkit-background-clip:text;color:transparent}
h2{font-size:15px;color:#1e40af;margin:0 0 8px}p{font-size:13px;line-height:1.6;margin:0}
.bar{height:10px;border-radius:5px;background:#e2e8f0;margin:6px 0}.bar i{display:block;height:100%;border-radius:5px;background:#60a5fa}
</style></head><body><div class="w">
<h1>匿名性と責任のバランス（サンプル）</h1>
<div class="card"><h2>🗣 みんなの声</h2><p>本音を言える匿名性を評価する声と、無責任な発言への懸念が拮抗しています。</p></div>
<div class="card"><h2>📊 意見の分布</h2><p>匿名を支持</p><div class="bar"><i style="width:62%"></i></div><p>実名を支持</p><div class="bar"><i style="width:38%"></i></div></div>
<div class="card"><h2>💡 解決のアイデア</h2><p>① 段階的な実名化<br>② AIによる言い換え提案<br>③ 少人数の班で議論</p></div>
<div class="card"><h2>⚖ 残る論点</h2><p>誰が最終的な責任を持つのか、ルールを誰が決めるのか。</p></div>
<div class="card"><h2>🚀 次のステップ</h2><p>小さく試して効果を測る実験を、来月の自治会で提案する。</p></div>
</div></body></html>`;

// key -> { expiresAt, promise }
const cache = new Map();

export function clearVisualReportCache() {
  cache.clear();
}

async function requestRender(rendererUrl, payload) {
  const res = await fetch(`${rendererUrl.replace(/\/$/, "")}/render`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(RENDER_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`renderer responded ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

export function getRendererUrl() {
  return process.env.VRC_RENDERER_URL || "http://vrc-renderer:3100";
}

/** 幅 375px のレポート HTML を、そのまま縦長 1 枚の PNG にする（手元保存用。キャッシュしない） */
export function renderReportPage(html, rendererUrl = getRendererUrl()) {
  return requestRender(rendererUrl, { html, layout: "page" });
}

/**
 * entries: [{ key, html, title }]（表示順）。今の時間帯の1件を PNG にして返す。
 * 同じ key の描画結果はキャッシュし、同時アクセスでも描画は1回にまとめる。
 */
export function getRotatingImage({ entries, rendererUrl, now = Date.now(), emptyMessage }) {
  let key;
  let payload;
  let ttl;
  if (entries.length === 0) {
    key = `placeholder:${emptyMessage}`;
    payload = { html: buildPlaceholderHtml(emptyMessage), title: "ビジュアルレポート", page: "" };
    ttl = PLACEHOLDER_CACHE_TTL_MS;
  } else {
    const i = pickRotation(entries.length, now);
    const e = entries[i];
    const page = entries.length > 1 ? `${i + 1} / ${entries.length}` : "";
    key = `${e.key}|${page}`;
    payload = { html: e.html, title: truncate(e.title || "", 40), page };
    ttl = IMAGE_CACHE_TTL_MS;
  }

  const hit = cache.get(key);
  if (hit && hit.expiresAt > now) return hit.promise;
  const promise = requestRender(rendererUrl, payload);
  cache.set(key, { expiresAt: now + ttl, promise });
  promise.catch(() => cache.delete(key));
  return promise;
}
