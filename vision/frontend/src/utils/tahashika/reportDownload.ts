// [tahashika] 論点ページの「PDFダウンロード」「画像ダウンロード」「HTMLダウンロード」「JSONダウンロード」「すべてダウンロード」の実装。
// 上流ではボタンが置かれているだけで、押しても何も起きなかった。
// - PDF：内容を印刷用ページにして、ブラウザの印刷（「PDF として保存」）を開く。日本語も文字のまま保存される。
// - 画像：イラスト要約（AI が生成した HTML）を画面外の iframe に描画して PNG に変換し、ダウンロードさせる。
//   変換に失敗したら HTML ファイルとしてダウンロードさせる。
import { toPng } from "html-to-image";

export interface PrintSection {
  heading: string;
  /** そのまま差し込む HTML（画面に表示中の要素の innerHTML など） */
  html: string;
}

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ] as string
  );

/** ファイル名に使えない文字を除く */
export const toFileName = (s: string) =>
  (s || "report")
    .replace(/[\\/:*?"<>|\r\n]+/g, " ")
    .trim()
    .slice(0, 60) || "report";

/** クリックと同時に呼ぶ（非同期処理の後だとポップアップがブロックされるため） */
export const openPrintWindow = (): Window | null => {
  const w = window.open("", "_blank");
  if (w) {
    w.document.write(
      '<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><title>準備中…</title></head><body style="font-family:sans-serif;padding:24px;color:#555">ダウンロードの準備中です…</body></html>'
    );
    w.document.close();
  }
  return w;
};

/** 画面で使っているスタイル（Tailwind など）を印刷用ページにも読み込む */
const collectStyles = () =>
  Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))
    .map((el) => {
      if (el instanceof HTMLLinkElement) {
        return `<link rel="stylesheet" href="${escapeHtml(el.href)}">`;
      }
      return `<style>${el.textContent ?? ""}</style>`;
    })
    .join("\n");

/**
 * 印刷用ページを作って印刷ダイアログを開く。
 * target: openPrintWindow() で開いた窓。null（ポップアップがブロックされた等）なら画面内の見えない iframe で印刷する。
 */
export const printSections = (
  title: string,
  sections: PrintSection[],
  target: Window | null
) => {
  const body = sections
    .map(
      (s) =>
        `<section class="tahashika-print-section"><h2 class="tahashika-print-heading">${escapeHtml(
          s.heading
        )}</h2>${s.html}</section>`
    )
    .join("");
  const doc = `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
${collectStyles()}
<style>
  @page { margin: 14mm; }
  html, body { background: #fff !important; }
  body { padding: 24px; color: #27272a; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .tahashika-print-title { font-size: 22px; font-weight: 700; margin: 0 0 4px; }
  .tahashika-print-meta { font-size: 12px; color: #71717a; margin: 0 0 24px; }
  .tahashika-print-section { margin-bottom: 32px; }
  .tahashika-print-section + .tahashika-print-section { break-before: page; }
  .tahashika-print-heading { font-size: 18px; font-weight: 700; border-left: 4px solid #2D80FF; padding-left: 8px; margin: 0 0 16px; }
  .tahashika-print-section img { max-width: 100%; height: auto; }
  @media print { body { padding: 0; } }
</style></head><body>
<h1 class="tahashika-print-title">${escapeHtml(title)}</h1>
<p class="tahashika-print-meta">${escapeHtml(location.href)}　${escapeHtml(
    new Date().toLocaleString("ja-JP")
  )}</p>
${body}
</body></html>`;

  let win: Window | null = target && !target.closed ? target : null;
  let frame: HTMLIFrameElement | null = null;
  if (!win) {
    frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText =
      "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
    document.body.appendChild(frame);
    win = frame.contentWindow;
  }
  if (!win) return;
  const w = win;
  w.document.open();
  w.document.write(doc);
  w.document.close();

  let printed = false;
  const doPrint = () => {
    if (printed) return;
    printed = true;
    w.focus();
    w.print();
    if (frame) setTimeout(() => frame?.remove(), 60_000);
  };
  // スタイルシートの読み込みを待ってから印刷（読み込みが遅くても 3 秒で印刷する）
  const links = Array.from(
    w.document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')
  );
  let pending = links.length;
  if (pending === 0) {
    setTimeout(doPrint, 100);
  } else {
    const done = () => {
      pending -= 1;
      if (pending <= 0) setTimeout(doPrint, 100);
    };
    for (const l of links) {
      l.addEventListener("load", done);
      l.addEventListener("error", done);
    }
    setTimeout(doPrint, 3000);
  }
};

const triggerDownload = (href: string, fileName: string) => {
  const a = document.createElement("a");
  a.href = href;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
};

/** AI が生成したイラスト要約の HTML を PNG（data URL）にする */
export const renderVisualReportPng = async (html: string): Promise<string> => {
  const frame = document.createElement("iframe");
  // スクリプトは動かさない（表示中の iframe と同じ制限）。中身を読み取るため same-origin だけ許可
  frame.setAttribute("sandbox", "allow-same-origin");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText =
    "position:fixed;left:-10000px;top:0;width:900px;height:800px;border:0;background:#fff";
  document.body.appendChild(frame);
  try {
    await new Promise<void>((resolve) => {
      frame.onload = () => resolve();
      frame.srcdoc = html;
      setTimeout(resolve, 5000);
    });
    const doc = frame.contentDocument;
    if (!doc?.body) throw new Error("イラスト要約を読み込めませんでした");
    await doc.fonts?.ready?.catch(() => undefined);
    await new Promise((r) => setTimeout(r, 300));
    const root = doc.documentElement;
    const width = Math.max(root.scrollWidth, doc.body.scrollWidth);
    const height = Math.max(root.scrollHeight, doc.body.scrollHeight);
    frame.style.height = `${height}px`;
    return await toPng(doc.body, {
      width,
      height,
      pixelRatio: 2,
      backgroundColor:
        frame.contentWindow?.getComputedStyle(doc.body).backgroundColor ||
        "#ffffff",
    });
  } finally {
    frame.remove();
  }
};

/**
 * 保存用の HTML。画面では sandbox の iframe に入れてスクリプトを止めているが、保存したファイルには
 * その制限が付かないので、ファイル自身にスクリプトなどを動かさない指定を入れる。
 * 本文より必ず先に読まれるよう、<head> の中ではなくファイルの先頭に置く。
 */
export const toStandaloneHtml = (html: string) =>
  `<!DOCTYPE html>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'; frame-src 'none'; form-action 'none'">
${html.replace(/^\s*<!DOCTYPE[^>]*>\s*/i, "")}`;

const downloadText = (content: string, type: string, fileName: string) => {
  const url = URL.createObjectURL(
    new Blob([content], { type: `${type};charset=utf-8` })
  );
  triggerDownload(url, fileName);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
};

/** イラスト要約を HTML ファイルのままダウンロード */
export const downloadVisualReportHtml = (html: string, baseName: string) =>
  downloadText(
    toStandaloneHtml(html),
    "text/html",
    `${toFileName(baseName)}_イラスト要約.html`
  );

/** 意見の共通点と違い・意見まとめを JSON でダウンロード */
export const downloadReportJson = (
  data: object,
  question: string,
  type: string
) =>
  downloadText(
    `${JSON.stringify(
      {
        question,
        type,
        url: `${location.origin}${location.pathname}`,
        ...data,
      },
      null,
      2
    )}\n`,
    "application/json",
    `${toFileName(question)}_${type}.json`
  );

/** イラスト要約を PNG でダウンロード。失敗したら HTML ファイルでダウンロード */
export const downloadVisualReport = async (html: string, baseName: string) => {
  try {
    const png = await renderVisualReportPng(html);
    triggerDownload(png, `${toFileName(baseName)}_イラスト要約.png`);
  } catch (e) {
    console.error("[download] PNG 変換に失敗したため HTML で保存します", e);
    downloadVisualReportHtml(html, baseName);
  }
};
