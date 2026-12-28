import { forwardRef, useEffect, useImperativeHandle, useState } from "react";
import { useMediaQuery } from "../../../hooks/useMediaQuery";
import { type MessageType } from "../../../types";
import { useTutorial } from "../../tutorial/TutorialContext"; // [tahashika]
import { FloatingChatButton } from "../mobile/FloatingChatButton";
import { ChatProvider, useChat } from "./ChatProvider";
import { ChatSheet } from "./ChatSheet";

interface FloatingChatProps {
  onSendMessage?: (message: string) => void;
  onClose?: () => void;
  onOpen?: () => void;
  disabled?: boolean;
  disabledMessage?: string;
}

export interface FloatingChatRef {
  addMessage: (content: string, type: MessageType) => void;
  startStreamingMessage: (content: string, type: MessageType) => string;
  updateStreamingMessage: (id: string, content: string) => void;
  endStreamingMessage: (id: string) => void;
  clearMessages: () => void;
  open: () => void; // [tahashika]
}

// [tahashika] PC 表示のチャット欄（画面右に固定）の位置を決める。
// 上流はチャット欄を z-0 で画面下端まで伸ばしていたため、縦の狭い画面でページ末尾のフッター（z-20）が
// 見えると、チャット欄の下部（入力欄）がフッターの下に隠れて入力できなくなっていた。
// そこで上端をヘッダーの下端、下端をフッターの上端（フッターが画面外なら画面の下端）に合わせる。
// 本文の残りが最低限の高さより短くなったら、高さを保ったまま、本文と一緒に上へ流す（ヘッダーの下に隠れていく）。
// フッターには重ねない。
const DESKTOP_CHAT_MIN_HEIGHT = 360;

function useDesktopChatBounds(enabled: boolean) {
  const [bounds, setBounds] = useState({ top: 75, bottom: 0 });

  useEffect(() => {
    if (!enabled) return;
    let frame = 0;

    const update = () => {
      frame = 0;
      const viewportHeight = window.innerHeight;
      const header = document.querySelector("header");
      const footer = document.querySelector("footer");
      const headerBottom = header
        ? Math.max(0, Math.round(header.getBoundingClientRect().bottom))
        : 75;
      const footerTop = footer
        ? footer.getBoundingClientRect().top
        : viewportHeight;
      const minHeight = Math.min(
        DESKTOP_CHAT_MIN_HEIGHT,
        Math.max(0, viewportHeight - headerBottom)
      );
      const bottom = Math.max(0, Math.round(viewportHeight - footerTop));
      const top = Math.min(headerBottom, viewportHeight - bottom - minHeight);
      setBounds((prev) =>
        prev.top === top && prev.bottom === bottom ? prev : { top, bottom }
      );
    };

    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    // ページの内容が読み込まれて長さが変わったとき（スクロールは起きない）にも計算し直す
    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(schedule)
        : null;
    resizeObserver?.observe(document.body);

    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      resizeObserver?.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [enabled]);

  return bounds;
}

const FloatingChatInner = forwardRef<FloatingChatRef, FloatingChatProps>(
  (
    {
      onSendMessage,
      onClose,
      onOpen,
      disabled = false,
      disabledMessage = "このテーマではコメントが無効化されています",
    },
    ref
  ) => {
    const [isOpen, setIsOpen] = useState(false);
    const [hasUnread, setHasUnread] = useState(false);
    const isDesktop = useMediaQuery("(min-width: 1280px)");
    const desktopBounds = useDesktopChatBounds(isDesktop);

    const {
      addMessage,
      startStreamingMessage,
      updateStreamingMessage,
      endStreamingMessage,
      clearMessages,
    } = useChat();

    // On desktop, chat is always open
    useEffect(() => {
      if (isDesktop && !isOpen) {
        setIsOpen(true);
        onOpen?.();
      }
    }, [isDesktop, isOpen, onOpen]);

    const handleOpen = () => {
      setIsOpen(true);
      setHasUnread(false);
      onOpen?.();
    };

    const handleClose = () => {
      // Only allow closing on mobile
      if (!isDesktop) {
        setIsOpen(false);
        onClose?.();
      }
    };

    // [tahashika] はじめての人向けの体験に、送ったことと返事が来たことを知らせる
    const { notify } = useTutorial();
    const handleSendMessage = (message: string) => {
      notify("sent");
      onSendMessage?.(message);
    };

    useImperativeHandle(ref, () => ({
      addMessage: (content: string, type: MessageType) => {
        addMessage(content, type);
        if (type === "system") notify("reply"); // [tahashika]
        if (!isOpen) setHasUnread(true);
      },
      startStreamingMessage: (content: string, type: MessageType) => {
        const id = startStreamingMessage(content, type);
        if (!isOpen) setHasUnread(true);
        return id;
      },
      updateStreamingMessage,
      endStreamingMessage,
      clearMessages,
      open: handleOpen, // [tahashika]
    }));

    return (
      <>
        {/* On mobile: Show floating button when chat is closed */}
        {!isDesktop && !isOpen && (
          <FloatingChatButton
            onClick={handleOpen}
            hasUnread={hasUnread}
            disabled={disabled}
          />
        )}

        {/* Chat view - desktop: fixed sidebar, mobile: bottom sheet */}
        <div
          className={`
            ${
              isDesktop
                ? "fixed right-0 w-[480px] border-l border-b border-neutral-200 bg-white z-30 overflow-hidden"
                : ""
            }
          `}
          style={
            isDesktop
              ? { top: desktopBounds.top, bottom: desktopBounds.bottom }
              : undefined
          }
        >
          {(isDesktop || isOpen) && (
            <ChatSheet
              isOpen={isOpen}
              onClose={handleClose}
              onSendMessage={handleSendMessage}
              isDesktop={isDesktop}
              disabled={disabled}
              disabledMessage={disabledMessage}
            />
          )}
        </div>
      </>
    );
  }
);

export const FloatingChat = forwardRef<FloatingChatRef, FloatingChatProps>(
  (props, ref) => {
    return (
      <ChatProvider>
        <FloatingChatInner {...props} ref={ref} />
      </ChatProvider>
    );
  }
);

FloatingChat.displayName = "FloatingChat";
