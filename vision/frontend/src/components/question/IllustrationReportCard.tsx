import { Maximize2, Minus, Plus } from "lucide-react";
import { ReactNode, useRef, useState } from "react";
import { DownloadButton } from "../ui";
import IllustrationViewer from "./IllustrationViewer"; // [tahashika]

interface IllustrationReportCardProps {
  title: string;
  downloadButtonText: string;
  children: ReactNode;
  className?: string;
  isEmpty?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  // [tahashika] ダウンロードボタンを押したとき。引数は本文の要素（折りたたみ中でも全文を含む）
  onDownload?: (content: HTMLElement | null) => void;
  downloadDisabled?: boolean;
  // [tahashika] 画面いっぱいに開いて拡大できるイラスト（HTML）
  viewerHtml?: string | null;
  // [tahashika] イラストを HTML ファイルのまま保存する
  onDownloadHtml?: () => void;
}

const IllustrationReportCard = ({
  title,
  downloadButtonText,
  children,
  className = "",
  isEmpty = false,
  emptyTitle = "まだ生成されていません",
  onDownload,
  downloadDisabled = false,
  viewerHtml = null,
  onDownloadHtml,
  emptyDescription = "多くの対話が集まると、意見をまとめたイラストが表示されるようになります。",
}: IllustrationReportCardProps) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isViewerOpen, setIsViewerOpen] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  const toggleExpanded = () => {
    setIsExpanded(!isExpanded);
  };

  return (
    // [tahashika] スマホでは、イラストを大きく見せるためカードごと画面の端近くまで広げる
    <div
      className={`bg-gray-100 rounded-xl p-4 md:p-6 mb-6 max-sm:-mx-5 ${className}`}
    >
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 mb-6">
        <h3 className="text-xl md:text-2xl font-bold text-gray-800">{title}</h3>
        <div className="flex flex-wrap gap-2">
          {viewerHtml && (
            <button
              type="button"
              onClick={() => setIsViewerOpen(true)}
              className="flex items-center gap-2 px-4 py-2 bg-blue-500 border border-blue-500 text-white rounded-lg hover:bg-blue-600 transition-colors font-bold text-sm md:text-base"
            >
              <Maximize2 className="w-5 h-5 md:w-6 md:h-6" />
              拡大して見る
            </button>
          )}
          <DownloadButton
            onClick={() => onDownload?.(contentRef.current)}
            disabled={isEmpty || downloadDisabled || !onDownload}
          >
            {downloadButtonText}
          </DownloadButton>
          {viewerHtml && onDownloadHtml && (
            <DownloadButton onClick={onDownloadHtml}>
              HTMLダウンロード
            </DownloadButton>
          )}
        </div>
      </div>
      {viewerHtml && (
        <IllustrationViewer
          html={viewerHtml}
          title={title}
          open={isViewerOpen}
          onOpenChange={setIsViewerOpen}
        />
      )}

      {/* [tahashika] スマホではカードの余白を細くする。ふちは残し、カードの中身だと分かるようにする */}
      <div
        data-tutorial="illustration-card" // 体験の案内で、イラストだけを明るくするとき
        data-expanded={isExpanded}
        className={`bg-blue-50 border-4 border-white rounded-2xl py-4 md:py-8 relative ${isEmpty ? "" : "max-sm:-mx-2"}`}
      >
        {isEmpty ? (
          // Empty state
          <div className="flex flex-col items-center justify-center gap-4 py-8">
            <div className="flex flex-col gap-2 text-center">
              <h4 className="text-xl font-bold text-zinc-500 leading-10 tracking-wide">
                {emptyTitle}
              </h4>
              <p className="text-base text-zinc-500 leading-8 tracking-wide">
                {emptyDescription}
              </p>
            </div>
          </div>
        ) : (
          // Normal content
          <>
            {/* [tahashika] 折りたたみ中は上端から見せる（上流は上下中央ぞろえで、題名が隠れていた） */}
            <div
              ref={contentRef}
              className={`${isExpanded ? "h-auto" : "h-[200px] md:h-[280px]"} overflow-hidden flex justify-center items-start`}
            >
              {children}
            </div>

            {/* グラデーションオーバーレイ（展開時は非表示） */}
            {!isExpanded && (
              <div className="absolute bottom-12 left-0 w-full h-[100px] bg-gradient-to-t from-blue-50 to-transparent pointer-events-none" />
            )}

            {/* すべて読む/閉じるボタン */}
            <div className="flex justify-center w-full mt-4">
              <button
                type="button"
                className="flex justify-center items-center gap-1 cursor-pointer bg-transparent border-none p-0 relative z-10 group"
                onClick={toggleExpanded}
                aria-label={isExpanded ? "閉じる" : "すべて読む"}
              >
                {isExpanded ? (
                  <>
                    <Minus className="w-6 h-6 text-blue-500" />
                    <span className="text-blue-500 font-bold relative">
                      閉じる
                      <span className="absolute bottom-0 left-0 w-0 h-0.5 bg-blue-500 transition-all duration-200 group-hover:w-full" />
                    </span>
                  </>
                ) : (
                  <>
                    <Plus className="w-6 h-6 text-blue-500" />
                    <span className="text-blue-500 font-bold relative">
                      すべて読む
                      <span className="absolute bottom-0 left-0 w-0 h-0.5 bg-blue-500 transition-all duration-200 group-hover:w-full" />
                    </span>
                  </>
                )}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default IllustrationReportCard;
