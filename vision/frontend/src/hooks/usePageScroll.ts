// [tahashika] ページを移ったときのスクロール位置（上流には無い追加）
// 進んだとき: 先頭から表示する。何もしないと前のページの位置が残り、読み込んだ内容が上に
//             差し込まれて一番下まで押し出される。
// 戻ったとき: 元の位置に戻す。内容は後から読み込まれるので、届く長さになるまで待つ。
import { useLayoutEffect } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

const RESTORE_LIMIT_MS = 5000;
const USER_INPUTS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

const positions = new Map<string, number>(); // 履歴ごとの位置

export function usePageScroll() {
  const { key } = useLocation();
  const navigationType = useNavigationType();

  // ページを移ったときだけ動かす
  useLayoutEffect(() => {
    window.history.scrollRestoration = "manual"; // ブラウザ任せだと、読み込み前の短いページで戻してしまう
    const target = navigationType === "POP" ? (positions.get(key) ?? 0) : 0;
    let restoring = target > 0;
    window.scrollTo({ top: 0, behavior: "instant" });

    const stopRestoring = () => {
      restoring = false;
      observer.disconnect();
      clearTimeout(timer);
      for (const type of USER_INPUTS) {
        window.removeEventListener(type, stopRestoring);
      }
    };
    const restore = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (!restoring || max < target) return;
      window.scrollTo({ top: target, behavior: "instant" });
      stopRestoring();
    };
    const remember = () => {
      if (!restoring) positions.set(key, window.scrollY);
    };

    const observer = new ResizeObserver(restore);
    const timer = setTimeout(stopRestoring, RESTORE_LIMIT_MS);
    if (restoring) {
      observer.observe(document.body);
      // 待っている間に利用者が操作したら、勝手に動かさない
      for (const type of USER_INPUTS) {
        window.addEventListener(type, stopRestoring, { passive: true });
      }
      restore();
    }
    window.addEventListener("scroll", remember, { passive: true });

    return () => {
      stopRestoring();
      window.removeEventListener("scroll", remember);
    };
  }, [key]);
}
