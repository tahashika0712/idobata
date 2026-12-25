// [tahashika] 管理画面「利用状況」（上流には無い追加）
// 画面の中身は deploy/tahashika/stats/public（このPC用のダッシュボードと共通）で、gateway の /stats/ から埋め込む。
// 数字の API はログイン済みのときだけ応答する（gateway.conf の /stats/api/）。
import { useEffect, useRef } from "react";
import type { FC } from "react";

const UsageStats: FC = () => {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const observerRef = useRef<ResizeObserver | null>(null);

  useEffect(() => () => observerRef.current?.disconnect(), []);

  // 枠の中で別にスクロールしないよう、中身の高さに合わせる
  const fitHeight = () => {
    const frame = frameRef.current;
    const body = frame?.contentDocument?.body;
    if (!frame || !body) return;
    observerRef.current?.disconnect();
    observerRef.current = new ResizeObserver(() => {
      frame.style.height = `${Math.ceil(body.getBoundingClientRect().height)}px`;
    });
    observerRef.current.observe(body);
  };

  return (
    <div>
      <h1 className="text-2xl font-bold mb-4">利用状況</h1>
      <iframe
        ref={frameRef}
        src="/stats/"
        title="利用状況"
        onLoad={fitHeight}
        className="block w-full border-0"
        style={{ height: "80vh" }}
      />
    </div>
  );
};

export default UsageStats;
