// 参加者・主催者がレポートを手元に保存するための HTML 組み立て。
// - 意見まとめ（ReportExample）と論点まとめ（DebateAnalysis）は構造化データなので、ここで HTML にする。
// - イラスト要約（QuestionVisualReport）は LLM が作った HTML をそのまま使い、スクリプトを無効化する CSP を差し込む。
// どれも幅 375px の縦長レイアウト（vrc-renderer の layout: "page" でそのまま PNG にできる）。

export const REPORT_KINDS = {
  opinion: "意見まとめ",
  debate: "論点まとめ",
  illustration: "イラスト要約",
};

const NO_SCRIPT_CSP =
  "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data:\">";

export function escapeHtml(s) {
  return String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]
  );
}

function formatDate(date) {
  const d = date ? new Date(date) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function page({ kindLabel, themeTitle, questionText, generatedAt, body }) {
  return `<!doctype html>
<html lang="ja"><head><meta charset="utf-8">
${NO_SCRIPT_CSP}
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(kindLabel)} - ${escapeHtml(questionText)}</title>
<style>
body{margin:0;background:#f1f5f9;color:#1e293b;font-family:"Hiragino Sans","Noto Sans JP","Yu Gothic",sans-serif}
.w{width:375px;margin:0 auto;padding:12px 0 20px}
.hd{margin:8px;padding:16px;border-radius:16px;background:#1e3a8a;color:#fff}
.hd .k{font-size:12px;opacity:.8;letter-spacing:.08em}
.hd h1{font-size:18px;line-height:1.5;margin:6px 0 4px}
.hd .t{font-size:12px;opacity:.85}
.card{background:#fff;border-radius:14px;box-shadow:0 1px 4px rgba(0,0,0,.08);margin:10px 8px;padding:14px 16px}
h2{font-size:15px;color:#1e40af;margin:0 0 8px}
p,li{font-size:13px;line-height:1.75;margin:0}
ul{margin:0;padding-left:1.2em}li+li{margin-top:6px}
.opt{border-left:4px solid #93c5fd;padding:4px 0 4px 10px;margin-top:8px}
.opt b{display:block;font-size:13px}
.ft{font-size:11px;color:#64748b;text-align:center;margin-top:12px}
</style></head><body><div class="w">
<div class="hd"><div class="k">${escapeHtml(kindLabel)}</div><h1>${escapeHtml(questionText)}</h1><div class="t">${escapeHtml(themeTitle)}</div></div>
${body}
<div class="ft">生成日時 ${escapeHtml(formatDate(generatedAt))}</div>
</div></body></html>`;
}

export function buildOpinionHtml({ themeTitle, questionText, report }) {
  const issues = (report?.issues ?? [])
    .map(
      (i) =>
        `<div class="card"><h2>${escapeHtml(i.title)}</h2><p>${escapeHtml(i.description)}</p></div>`
    )
    .join("\n");
  const body = `<div class="card"><h2>概要</h2><p>${escapeHtml(report?.introduction)}</p></div>\n${issues}`;
  return page({
    kindLabel: REPORT_KINDS.opinion,
    themeTitle,
    questionText,
    generatedAt: report?.updatedAt ?? report?.createdAt,
    body,
  });
}

export function buildDebateHtml({ themeTitle, questionText, debate }) {
  const list = (items) =>
    items?.length
      ? `<ul>${items.map((s) => `<li>${escapeHtml(s)}</li>`).join("")}</ul>`
      : "<p>（なし）</p>";
  const axes = (debate?.axes ?? [])
    .map(
      (a) =>
        `<div class="card"><h2>${escapeHtml(a.title)}</h2>${(a.options ?? [])
          .map(
            (o) =>
              `<div class="opt"><b>${escapeHtml(o.label)}</b><p>${escapeHtml(o.description)}</p></div>`
          )
          .join("")}</div>`
    )
    .join("\n");
  const body = `${axes}
<div class="card"><h2>合意できている点</h2>${list(debate?.agreementPoints)}</div>
<div class="card"><h2>意見が分かれている点</h2>${list(debate?.disagreementPoints)}</div>`;
  return page({
    kindLabel: REPORT_KINDS.debate,
    themeTitle,
    questionText,
    generatedAt: debate?.updatedAt ?? debate?.createdAt,
    body,
  });
}

/** LLM 生成のイラスト要約 HTML に、スクリプト・外部通信を止める CSP を差し込む */
export function buildIllustrationHtml({ html }) {
  const src = String(html ?? "");
  if (/<head[^>]*>/i.test(src))
    return src.replace(/<head[^>]*>/i, (m) => `${m}\n${NO_SCRIPT_CSP}`);
  if (/<html[^>]*>/i.test(src))
    return src.replace(
      /<html[^>]*>/i,
      (m) => `${m}<head>${NO_SCRIPT_CSP}</head>`
    );
  return `<!doctype html><html><head><meta charset="utf-8">${NO_SCRIPT_CSP}</head><body>${src}</body></html>`;
}

/** ダウンロード用の Content-Disposition（日本語ファイル名は RFC 5987 で渡す） */
export function contentDisposition(fileName) {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}
