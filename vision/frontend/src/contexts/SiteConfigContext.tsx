import React, { createContext, useContext, useEffect, useState } from "react";
import { apiClient } from "../services/api/apiClient";

interface SiteConfig {
  _id: string;
  title: string;
  aboutMessage: string;
}

interface SiteConfigContextType {
  siteConfig: SiteConfig | null;
  loading: boolean;
  error: string | null;
}

const SiteConfigContext = createContext<SiteConfigContextType>({
  siteConfig: null,
  loading: true,
  error: null,
});

export const useSiteConfig = () => useContext(SiteConfigContext);

export const SiteConfigProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [siteConfig, setSiteConfig] = useState<SiteConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchSiteConfig = async () => {
      const result = await apiClient.getSiteConfig();

      result.match(
        (data) => {
          setSiteConfig(data);
          setError(null);
        },
        (error) => {
          console.error("Failed to fetch site config:", error);
          setError("サイト設定の取得に失敗しました");
          setSiteConfig({
            _id: "default",
            title: "VR熟議ラボ（非公式・実験版）",
            aboutMessage: `# このサイトについて

VR熟議ラボは、VRChat のワールドと連動して「みんなで話し合う」体験を試すための、非公式の実験サイトです。
オープンソースの対話基盤「idobata」を改変して運用しており、開発元とは関係ありません。

## 参加のしかた
ワールド内の手元パネルに表示される参加用 URL をブラウザで開き、AI と対話して意見を伝えてください。

## データの扱い
- 対話の内容は、要約や立ち位置の分析のために外部の AI サービスへ送信されます。
- VRChat の表示名と、AI が推定した立場・要約は、ワールド内に表示・読み上げされます。
- 個人を特定できる情報（実名・連絡先など）は書き込まないでください。`,
          });
        }
      );

      setLoading(false);
    };

    fetchSiteConfig();
  }, []);

  return (
    <SiteConfigContext.Provider value={{ siteConfig, loading, error }}>
      {children}
    </SiteConfigContext.Provider>
  );
};
