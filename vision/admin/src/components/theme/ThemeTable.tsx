import React from "react";
import type { FC } from "react";
import { Link } from "react-router-dom";
import type { Theme } from "../../services/api/types";
import { Button } from "../ui/button";
import ThemePublicUrl from "./ThemePublicUrl"; // [tahashika]

interface ThemeTableProps {
  themes: Theme[];
  onDelete: (id: string) => void;
}

const ThemeTable: FC<ThemeTableProps> = ({ themes, onDelete }) => {
  const formatDate = (dateString?: string) => {
    if (!dateString) return "N/A";
    return new Date(dateString).toLocaleString("ja-JP");
  };

  // 環境変数からテーマ削除機能の有効/無効を取得
  // VITE_で始まる環境変数はクライアントサイドで利用可能
  const allowDeleteTheme = import.meta.env.VITE_ALLOW_DELETE_THEME === "true";

  return (
    <div className="overflow-x-auto">
      <table className="stack-table min-w-full bg-background border border-border max-md:px-4">
        <thead>
          <tr className="bg-muted">
            <th className="py-2 px-4 border-b text-left">タイトル</th>
            <th className="py-2 px-4 border-b text-left">スラッグ</th>
            <th className="py-2 px-4 border-b text-left">利用者向けURL</th>
            <th className="py-2 px-4 border-b text-left">ステータス</th>
            <th className="py-2 px-4 border-b text-left">作成日時</th>
            <th className="py-2 px-4 border-b text-center">アクション</th>
          </tr>
        </thead>
        <tbody>
          {themes.length === 0 ? (
            <tr>
              <td
                colSpan={6}
                className="py-4 text-center text-muted-foreground"
              >
                テーマがありません
              </td>
            </tr>
          ) : (
            themes.map((theme) => (
              <tr
                key={theme._id}
                className="hover:bg-muted/50 max-md:border-b max-md:last:border-0"
              >
                <td className="py-2 px-4 border-b max-md:font-bold">
                  {theme.title}
                </td>
                <td className="py-2 px-4 border-b" data-label="スラッグ">
                  {theme.slug}
                </td>
                <td className="py-2 px-4 border-b" data-label="利用者向けURL">
                  <ThemePublicUrl
                    themeId={theme._id}
                    isActive={theme.isActive}
                    compact
                  />
                </td>
                <td className="py-2 px-4 border-b">
                  <span
                    className={`inline-block px-2 py-1 rounded-full text-xs ${
                      theme.isActive
                        ? "bg-success/20 text-green-800"
                        : "bg-muted/50 text-muted-foreground"
                    }`}
                  >
                    {theme.isActive ? "アクティブ" : "非アクティブ"}
                  </span>
                </td>
                <td className="py-2 px-4 border-b" data-label="作成日時">
                  {formatDate(theme.createdAt)}
                </td>
                <td className="py-2 px-4 border-b flex justify-center space-x-2">
                  <Link to={`/themes/${theme._id}`}>
                    <Button variant="secondary">編集</Button>
                  </Link>
                  {allowDeleteTheme && (
                    <Button
                      variant="destructive"
                      onClick={() => onDelete(theme._id)}
                    >
                      削除
                    </Button>
                  )}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
};

export default ThemeTable;
