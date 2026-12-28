// [tahashika] イラスト要約を画面いっぱいに開き、拡大・縮小して見る（上流には無い追加）
import * as Dialog from "@radix-ui/react-dialog";
import { Minus, Plus, X } from "lucide-react";
import { useState } from "react";
import FittedHtmlFrame from "./FittedHtmlFrame";

const FIRST_MAX_ZOOM = 1.5; // 開いたときの大きさの上限
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;
const STEP = 0.25;

const TOOL_BUTTON =
  "flex h-10 min-w-10 flex-shrink-0 items-center justify-center rounded-lg border border-gray-300 bg-white px-2 text-sm font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-40";

interface IllustrationViewerProps {
  html: string;
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const IllustrationViewer = ({
  html,
  title,
  open,
  onOpenChange,
}: IllustrationViewerProps) => {
  const [zoom, setZoom] = useState<number | null>(null); // null = 画面に合わせる
  const [fitted, setFitted] = useState(1);
  const current = zoom ?? fitted;

  const change = (direction: 1 | -1) => {
    // 25% 刻みの、次の値へそろえる
    const next =
      direction > 0
        ? Math.floor(current / STEP + 1.001) * STEP
        : Math.ceil(current / STEP - 1.001) * STEP;
    setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next)));
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) setZoom(null);
    onOpenChange(next);
  };

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/60" />
        <Dialog.Content
          aria-describedby={undefined}
          data-tutorial-pause // 開いている間は、体験の案内を隠す
          className="fixed inset-0 z-[60] flex flex-col overflow-hidden bg-blue-50 md:inset-4 md:rounded-2xl"
        >
          <div className="flex flex-shrink-0 items-center gap-1.5 md:gap-2 border-b border-gray-200 bg-white px-3 py-2 md:px-4">
            <Dialog.Title className="mr-auto min-w-0 truncate text-sm font-bold text-gray-800 md:text-lg">
              {title}
            </Dialog.Title>
            <button
              type="button"
              className={TOOL_BUTTON}
              onClick={() => change(-1)}
              disabled={current <= MIN_ZOOM}
              aria-label="縮小する"
            >
              <Minus className="h-5 w-5" />
            </button>
            <span
              className="w-11 flex-shrink-0 text-center text-sm tabular-nums text-gray-700"
              aria-live="polite"
            >
              {Math.round(current * 100)}%
            </span>
            <button
              type="button"
              className={TOOL_BUTTON}
              onClick={() => change(1)}
              disabled={current >= MAX_ZOOM}
              aria-label="拡大する"
            >
              <Plus className="h-5 w-5" />
            </button>
            <button
              type="button"
              className={TOOL_BUTTON}
              onClick={() => setZoom(null)}
              disabled={zoom === null}
            >
              元の大きさ
            </button>
            <Dialog.Close className={TOOL_BUTTON} aria-label="閉じる">
              <X className="h-5 w-5" />
            </Dialog.Close>
          </div>
          <div className="min-h-0 flex-1">
            <FittedHtmlFrame
              html={html}
              title={`${title}（拡大表示）`}
              maxZoom={FIRST_MAX_ZOOM}
              zoom={zoom}
              onFit={setFitted}
              onKeyDown={(e) => {
                if (e.key === "Escape") handleOpenChange(false);
              }}
              className=""
            />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};

export default IllustrationViewer;
