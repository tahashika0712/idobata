// VRChat 向け HTML → PNG レンダラ（内部専用サービス）。
//
// POST /render  {"html": "...", "title": "見出し", "page": "1 / 3"}  →  image/png
// POST /render  {"html": "...", "layout": "page"}  →  幅375pxの縦長1枚の PNG（参加者・主催者の手元保存用）
//
// いどばたのビジュアルレポートは幅375pxの縦長インフォグラフィックなので、
// VRChat の画像上限 (2048x2048) に収まるよう、縦長ページを複数列に折り返した横長画像にする。
// ページ内の JavaScript は無効化し、外部通信は Google Fonts だけ許可する（LLM 生成 HTML 対策）。
import http from "node:http";
import puppeteer from "puppeteer";

const PORT = Number(process.env.PORT || 3100);
const MAX_PX = 2048;
const REPORT_WIDTH = 375; // ビジュアルレポートのコンテンツ幅（生成プロンプトで指定されている）
const SOURCE_SCALE = 2; // 元ページを撮る倍率（文字を潰さないため）
const PAD = 24;
const HEADER = 72;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const ALLOWED_HOSTS = new Set(["fonts.googleapis.com", "fonts.gstatic.com"]);

let browserPromise = null;
function getBrowser() {
  if (!browserPromise) {
    browserPromise = puppeteer
      .launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] })
      .catch((err) => {
        browserPromise = null;
        throw err;
      });
  }
  return browserPromise;
}

// VRChat 側スクリーンの縦横比（VisualReportDisplay の maxWidth / maxHeight = 4.0 / 2.4）
const TARGET_ASPECT = Number(process.env.TARGET_ASPECT || 4.0 / 2.4);

/**
 * 元画像 (srcW x srcH) を k 列に折り返すレイアウトを選ぶ。
 * 画像の上限 (maxPx) に収めたうえで、TARGET_ASPECT のスクリーンに等倍フィットさせたとき
 * 1列の見かけの幅（= 文字の大きさ）が最大になる k を採用する。
 * 戻り値の列幅・スライス高さは最終画像のピクセル。
 */
export function chooseLayout(srcW, srcH, maxPx = MAX_PX, targetAspect = TARGET_ASPECT) {
  let best = null;
  for (let k = 1; k <= 5; k++) {
    const sliceSrcH = Math.ceil(srcH / k);
    const wByWidth = (maxPx - (k + 1) * PAD) / k;
    const wByHeight = ((maxPx - 2 * PAD - HEADER) * srcW) / sliceSrcH;
    const colW = Math.floor(Math.min(wByWidth, wByHeight, srcW));
    const sliceH = Math.ceil((sliceSrcH * colW) / srcW);
    const width = k * colW + (k + 1) * PAD;
    const height = sliceH + 2 * PAD + HEADER;
    // スクリーン（幅 targetAspect, 高さ 1）に収めたときの1列の見かけの幅
    const score = colW * Math.min(targetAspect / width, 1 / height);
    if (!best || score > best.score) {
      best = { k, colW, sliceSrcH, sliceH, width, height, score };
    }
  }
  return best;
}

async function restrictRequests(page) {
  await page.setJavaScriptEnabled(false);
  await page.setRequestInterception(true);
  page.on("request", (req) => {
    const url = req.url();
    if (url.startsWith("data:") || url === "about:blank") return req.continue();
    try {
      const { protocol, hostname } = new URL(url);
      if (protocol === "https:" && ALLOWED_HOSTS.has(hostname)) return req.continue();
    } catch {
      // fallthrough
    }
    return req.abort();
  });
}

function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

async function render({ html, title, page: pageLabel, layout }) {
  const browser = await getBrowser();
  const page = await browser.newPage();
  let sheetPage = null;
  try {
    await restrictRequests(page);

    // 1) レポート本体を幅375pxで全体撮影
    await page.setViewport({ width: REPORT_WIDTH, height: 800, deviceScaleFactor: SOURCE_SCALE });
    await page.setContent(html, { waitUntil: "networkidle0", timeout: 20000 });
    const fullHeight = await page.evaluate(() =>
      Math.ceil(Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0))
    );
    const source = await page.screenshot({ type: "png", fullPage: true });
    if (layout === "page") return source;
    const srcW = REPORT_WIDTH * SOURCE_SCALE;
    const srcH = Math.max(1, fullHeight) * SOURCE_SCALE;

    // 2) 列に折り返した横長ページを組んで撮影
    const L = chooseLayout(srcW, srcH);
    const scale = L.colW / srcW;
    const dataUrl = `data:image/png;base64,${source.toString("base64")}`;
    const cols = Array.from({ length: L.k }, (_, i) => {
      const offset = Math.round(i * L.sliceSrcH * scale);
      return `<div class="col" style="left:${PAD + i * (L.colW + PAD)}px">
        <img src="${dataUrl}" style="width:${L.colW}px;top:${-offset}px">
      </div>`;
    }).join("");
    const sheet = `<!doctype html><html><head><meta charset="utf-8">
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Zen+Maru+Gothic:wght@500;700&display=block">
      <style>
      html,body{margin:0;background:#eef2f7;font-family:"Zen Maru Gothic",sans-serif}
      .hd{position:absolute;left:${PAD}px;right:${PAD}px;top:${PAD / 2}px;height:${HEADER}px;display:flex;align-items:center;justify-content:space-between;color:#1e293b}
      .hd b{font-size:30px}.hd span{font-size:24px;color:#64748b}
      .col{position:absolute;top:${PAD + HEADER}px;width:${L.colW}px;height:${L.sliceH}px;overflow:hidden;background:#fff;border-radius:10px;box-shadow:0 2px 6px rgba(0,0,0,.12)}
      .col img{position:absolute;left:0}
    </style></head><body>
      <div class="hd"><b>${escapeHtml(title)}</b><span>${escapeHtml(pageLabel)}</span></div>
      ${cols}
    </body></html>`;
    // 組版ページは自前の HTML（埋め込み画像 + Google Fonts）だけなので、リクエスト制限なしの別ページで描く。
    // （リクエスト傍受中に巨大な data: URL を読むと puppeteer が待ち続けることがある）
    sheetPage = await browser.newPage();
    await sheetPage.setViewport({ width: L.width, height: L.height, deviceScaleFactor: 1 });
    await sheetPage.setContent(sheet, { waitUntil: "load", timeout: 20000 });
    await sheetPage.evaluate(() => document.fonts.ready);
    return await sheetPage.screenshot({ type: "png", clip: { x: 0, y: 0, width: L.width, height: L.height } });
  } finally {
    await page.close().catch(() => {});
    if (sheetPage) await sheetPage.close().catch(() => {});
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "Content-Type": "text/plain" });
    return res.end("ok");
  }
  if (req.method !== "POST" || req.url !== "/render") {
    res.writeHead(404);
    return res.end();
  }
  let size = 0;
  const chunks = [];
  req.on("data", (c) => {
    size += c.length;
    if (size > MAX_BODY_BYTES) req.destroy();
    else chunks.push(c);
  });
  req.on("end", async () => {
    try {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (typeof body.html !== "string" || body.html.length === 0) {
        res.writeHead(400, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ error: "html is required" }));
      }
      const png = await render(body);
      res.writeHead(200, { "Content-Type": "image/png", "Content-Length": png.length });
      res.end(png);
    } catch (err) {
      console.error("[vrc-renderer] render failed:", err);
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "render failed" }));
    }
  });
});

server.listen(PORT, () => console.log(`[vrc-renderer] listening on ${PORT}`));
