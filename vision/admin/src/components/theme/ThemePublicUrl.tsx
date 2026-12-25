// [tahashika] 利用者向けのテーマ URL を表示・コピーする部品（上流には無い追加）
import { useState } from "react";
import type { FC } from "react";

// 利用者画面のベース URL。ビルド時に VITE_PUBLIC_SITE_URL で指定する。
// 未指定なら管理画面のホスト名から推測する（idobata-admin.example.com → idobata.example.com、:8081 → :8080）。
export const getPublicSiteUrl = (): string => {
  const configured = import.meta.env.VITE_PUBLIC_SITE_URL;
  if (typeof configured === "string" && configured.trim() !== "") {
    return configured.trim().replace(/\/+$/, "");
  }
  const { protocol, hostname, port } = window.location;
  const host = hostname.replace(/-admin(?=\.)/, "");
  const guessedPort = port === "8081" ? "8080" : port;
  return `${protocol}//${host}${guessedPort ? `:${guessedPort}` : ""}`;
};

export const getThemePublicUrl = (themeId: string): string =>
  `${getPublicSiteUrl()}/themes/${themeId}`;

interface ThemePublicUrlProps {
  themeId: string;
  isActive?: boolean;
  compact?: boolean;
}

const ThemePublicUrl: FC<ThemePublicUrlProps> = ({
  themeId,
  isActive = true,
  compact = false,
}) => {
  const [copied, setCopied] = useState(false);
  const url = getThemePublicUrl(themeId);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // クリップボード API が使えない環境向けのフォールバック
      const ta = document.createElement("textarea");
      ta.value = url;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      className={
        compact ? "" : "mb-6 p-4 border border-border rounded bg-muted/30"
      }
    >
      {!compact && (
        <div className="font-medium mb-2">利用者向けURL（参加者に配るURL）</div>
      )}
      <div className="flex items-center gap-2 flex-wrap">
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary underline break-all text-sm"
        >
          {url}
        </a>
        <button
          type="button"
          onClick={copy}
          className="px-2 py-1 text-xs border border-border rounded hover:bg-muted whitespace-nowrap"
        >
          {copied ? "コピーしました" : "コピー"}
        </button>
      </div>
      {!isActive && (
        <div className="text-xs text-muted-foreground mt-1">
          ※ 非アクティブのため、利用者画面の一覧には表示されません
        </div>
      )}
    </div>
  );
};

export default ThemePublicUrl;
