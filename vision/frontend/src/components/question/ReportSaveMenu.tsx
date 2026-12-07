import { Download, FileCode, Image, Loader2, Share2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

// 参加者がレポートを自分の端末に保存・共有するメニュー。
// backend の GET /api/themes/:themeId/questions/:questionId/export/:file を使う。
//   file: <kind>.png | <kind>.html | all.zip（kind = opinion / debate / illustration）

type ReportKind = "opinion" | "debate" | "illustration";

interface ReportSaveMenuProps {
  themeId: string;
  questionId: string;
  /** 1種類のレポートを保存するとき。省略時は「すべて（ZIP）」 */
  kind?: ReportKind;
  label?: string;
}

const API_BASE = `${import.meta.env.VITE_API_BASE_URL ?? ""}/api`;

function fileNameFrom(res: Response, fallback: string) {
  const cd = res.headers.get("Content-Disposition") ?? "";
  const star = /filename\*=UTF-8''([^;]+)/i.exec(cd);
  if (star) {
    try {
      return decodeURIComponent(star[1]);
    } catch {
      // fall through
    }
  }
  return fallback;
}

async function fetchExport(themeId: string, questionId: string, file: string) {
  const res = await fetch(
    `${API_BASE}/themes/${themeId}/questions/${questionId}/export/${file}`
  );
  if (!res.ok) {
    throw new Error(
      res.status === 503
        ? "画像の作成サービスが止まっています。HTMLで保存してください。"
        : res.status === 404
          ? "このレポートはまだ作成されていません。"
          : "保存に失敗しました。時間をおいてもう一度お試しください。"
    );
  }
  const blob = await res.blob();
  return new File([blob], fileNameFrom(res, file), { type: blob.type });
}

function downloadFile(file: File) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function canShareFiles() {
  if (
    typeof navigator === "undefined" ||
    !navigator.share ||
    !navigator.canShare
  )
    return false;
  try {
    return navigator.canShare({
      files: [
        new File([new Blob(["x"], { type: "image/png" })], "x.png", {
          type: "image/png",
        }),
      ],
    });
  } catch {
    return false;
  }
}

const ReportSaveMenu = ({
  themeId,
  questionId,
  kind,
  label,
}: ReportSaveMenuProps) => {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const shareable = canShareFiles();

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node))
        setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const run = async (file: string, mode: "download" | "share") => {
    setBusy(file + mode);
    setError(null);
    try {
      const f = await fetchExport(themeId, questionId, file);
      if (mode === "share") {
        try {
          await navigator.share({ files: [f], title: f.name });
        } catch (e) {
          // ユーザーが共有シートを閉じただけなら何もしない
          if ((e as DOMException)?.name !== "AbortError") downloadFile(f);
        }
      } else {
        downloadFile(f);
      }
      setOpen(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const items = kind
    ? [
        {
          key: `${kind}.png`,
          mode: "download" as const,
          icon: Image,
          text: "画像（PNG）で保存",
        },
        {
          key: `${kind}.html`,
          mode: "download" as const,
          icon: FileCode,
          text: "HTMLで保存",
        },
        ...(shareable
          ? [
              {
                key: `${kind}.png`,
                mode: "share" as const,
                icon: Share2,
                text: "画像を共有（LINE・メールなど）",
              },
            ]
          : []),
      ]
    : [
        {
          key: "all.zip",
          mode: "download" as const,
          icon: Download,
          text: "すべてZIPで保存（PNG＋HTML）",
        },
      ];

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-2 px-4 py-2 bg-white border border-blue-500 text-blue-500 rounded-lg hover:bg-blue-50 transition-colors font-bold text-sm md:text-base"
      >
        <Download className="w-5 h-5 md:w-6 md:h-6" />
        {label ?? (kind ? "保存・共有" : "すべて保存")}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 z-20 mt-2 w-64 rounded-lg border border-gray-200 bg-white py-1 shadow-lg"
        >
          {items.map((it) => {
            const Icon = it.icon;
            const isBusy = busy === it.key + it.mode;
            return (
              <button
                key={it.key + it.mode}
                type="button"
                role="menuitem"
                disabled={busy !== null}
                onClick={() => run(it.key, it.mode)}
                className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-gray-700 hover:bg-blue-50 disabled:opacity-60"
              >
                {isBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Icon className="h-4 w-4" />
                )}
                {it.text}
              </button>
            );
          })}
          {error && <p className="px-4 py-2 text-xs text-red-600">{error}</p>}
        </div>
      )}
    </div>
  );
};

export default ReportSaveMenu;
