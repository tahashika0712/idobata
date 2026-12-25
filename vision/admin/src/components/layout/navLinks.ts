// [tahashika] メニューの項目（PC の左メニューと、スマホの「メニュー」で共用）
import { getPublicSiteUrl } from "../theme/ThemePublicUrl";

export const navLinks = [
  { to: "/", label: "ダッシュボード", exact: true },
  { to: "/usage", label: "利用状況", exact: true },
  { to: "/ai-usage", label: "AI の利用と費用", exact: true },
  { to: "/themes", label: "テーマ管理", exact: false },
  { to: "/siteConfig/edit", label: "サイト設定", exact: true },
  { to: "/ai-models", label: "AI モデル設定", exact: true },
  { to: "/access", label: "公開・アクセス設定", exact: true },
  { to: "/errors", label: "エラー確認", exact: true },
];

/** 利用者向けのサイトを、統計に数えない印を付けて開く URL（gateway.conf の /preview） */
export const previewUrl = `${getPublicSiteUrl()}/preview`;

/** 解説ページ「いどばたのしくみ」 */
export const explainerUrl = `${getPublicSiteUrl()}/shikumi`;
