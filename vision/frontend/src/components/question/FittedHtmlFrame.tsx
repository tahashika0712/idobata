import { useEffect, useRef } from "react";

// AI への指示で決めているイラストの幅（375px）に、まわりの余白を足した幅
const DESIGN_WIDTH = 383;

interface FittedHtmlFrameProps {
  html: string;
  title: string;
  /** 枠の幅に合わせるときの、拡大の上限 */
  maxZoom?: number;
  /** 枠の幅に合わせず、この倍率で表示する（枠からはみ出した分はスクロールして見る） */
  zoom?: number | null;
  /** 枠の幅に合わせたときの倍率を知らせる */
  onFit?: (zoom: number) => void;
  /** 枠の中で押されたキーを受け取る */
  onKeyDown?: (event: KeyboardEvent) => void;
  className?: string;
}

/**
 * [tahashika] AI が作ったイラスト要約（HTML）を、枠の横幅に合わせて表示する。
 * イラストは横幅 375px 固定で作られるため、それより狭いスマホでは右側が切れていた。
 * ページの中では元の大きさまで（大きくするとスクロールが長くなる）。拡大は IllustrationViewer で行う。
 */
const FittedHtmlFrame = ({
  html,
  title,
  maxZoom = 1,
  zoom: fixedZoom = null,
  onFit,
  onKeyDown,
  className = "rounded-2xl",
}: FittedHtmlFrameProps) => {
  const ref = useRef<HTMLIFrameElement>(null);

  const fit = () => {
    const frame = ref.current;
    const root = frame?.contentDocument?.documentElement;
    if (!frame?.clientWidth || !root) return;
    if (fixedZoom !== null) {
      root.style.setProperty("zoom", String(fixedZoom));
      return;
    }
    // まず設計どおりの幅で組めるように合わせる（外枠だけが細くなって中身が切れる作りもあるため）
    let zoom = Math.min(maxZoom, frame.clientWidth / DESIGN_WIDTH);
    root.style.setProperty("zoom", String(zoom));
    // それでも横にはみ出す分があれば、もう一段縮める
    if (root.scrollWidth > root.clientWidth) {
      zoom *= root.clientWidth / root.scrollWidth;
      root.style.setProperty("zoom", String(zoom));
    }
    onFit?.(zoom);
  };
  // 後から呼ばれる処理でも、いつも最新の指定を使う
  const latest = useRef({ fit, onKeyDown });
  latest.current = { fit, onKeyDown };

  useEffect(() => latest.current.fit(), [fixedZoom, maxZoom]);

  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    // 画面の回転などで枠の幅が変わったら合わせ直す
    let width = frame.clientWidth;
    const observer = new ResizeObserver(() => {
      if (frame.clientWidth === width) return;
      width = frame.clientWidth;
      latest.current.fit();
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  return (
    <iframe
      ref={ref}
      srcDoc={html}
      onLoad={() => {
        latest.current.fit();
        const doc = ref.current?.contentDocument;
        // 文字の形が後から読み込まれると幅が変わることがある
        doc?.fonts?.ready.then(() => latest.current.fit());
        doc?.addEventListener("keydown", (e) => latest.current.onKeyDown?.(e));
      }}
      className={`w-full h-full border-0 ${className}`}
      title={title}
      sandbox="allow-same-origin"
    />
  );
};

export default FittedHtmlFrame;
