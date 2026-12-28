// [tahashika] 体験の案内を出している間、後ろのページを動かさない（上流には無い追加）
import { useEffect, useRef } from "react";

const KEYS = [" ", "PageUp", "PageDown", "ArrowUp", "ArrowDown", "Home", "End"];

/** 触った場所から boundary までの間に、その向きへまだ動かせる欄（チャットの会話など）があるか */
function canScrollInside(
  start: EventTarget | null,
  boundary: HTMLElement | null,
  dy: number // 正なら、下を読み進める向き
): boolean {
  let el = start instanceof Element ? start : null;
  if (!boundary || !el || !boundary.contains(el)) return false;
  for (; el; el = el.parentElement) {
    const room =
      dy > 0 ? el.scrollHeight - el.clientHeight - el.scrollTop : el.scrollTop;
    if (room > 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) {
      return true;
    }
    if (el === boundary) return false;
  }
  return false;
}

/**
 * ページを動かないようにする（プログラムからは動かせる）。
 * findArea は、中だけ動かせる範囲（チャットの会話など）を返す
 */
export function useScrollLock(
  active: boolean,
  findArea: () => HTMLElement | null = () => null
) {
  const latest = useRef(findArea);
  latest.current = findArea;

  // 指を離したあとの勢いや、イラストの枠の中からの続きでも動かないように、ページ自体を止める
  useEffect(() => {
    if (!active) return;
    const root = document.documentElement;
    // PC でスクロールバーが消えて、画面の幅が変わるのを防ぐ
    if (window.innerWidth > root.clientWidth) {
      root.style.setProperty("scrollbar-gutter", "stable");
    }
    root.style.overflow = "hidden";
    return () => {
      root.style.removeProperty("overflow");
      root.style.removeProperty("scrollbar-gutter");
    };
  }, [active]);

  useEffect(() => {
    if (!active) return;
    let lastY = 0;
    const stop = (e: Event, dy: number) => {
      if (canScrollInside(e.target, latest.current(), dy)) return;
      if (e.cancelable) e.preventDefault();
    };
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) stop(e, e.deltaY); // Ctrl は拡大・縮小
    };
    const onTouchStart = (e: TouchEvent) => {
      lastY = e.touches[0].clientY;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 1) return;
      const y = e.touches[0].clientY;
      stop(e, lastY - y);
      lastY = y;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const at = e.target as Element;
      if (!KEYS.includes(e.key)) return;
      // 文字の欄では、カーソルを動かすキーはそのまま使える。ページごと動かすキーだけ止める
      const typing = at.closest?.("input, textarea, select");
      if (typing && !e.key.startsWith("Page")) return;
      if (e.key === " " && at.closest?.("button, a")) return; // ボタンを押す操作
      stop(e, 0);
    };
    const options = { passive: false, capture: true };
    window.addEventListener("wheel", onWheel, options);
    window.addEventListener("touchstart", onTouchStart, options);
    window.addEventListener("touchmove", onTouchMove, options);
    window.addEventListener("keydown", onKeyDown, options);
    return () => {
      window.removeEventListener("wheel", onWheel, options);
      window.removeEventListener("touchstart", onTouchStart, options);
      window.removeEventListener("touchmove", onTouchMove, options);
      window.removeEventListener("keydown", onKeyDown, options);
    };
  }, [active]);
}
