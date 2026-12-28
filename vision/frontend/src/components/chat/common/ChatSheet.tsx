import { Bot, Loader2, Mic, Square } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { useSiteConfig } from "../../../contexts/SiteConfigContext"; // [tahashika]
import { useDraggable } from "../../../hooks/useDraggable";
import { useSpeechRecognition } from "../../../hooks/useSpeechRecognition";
import { isImeKeyDown } from "../../../lib/ime";
import { useTutorial } from "../../tutorial/TutorialContext"; // [tahashika]
import { Button } from "../../ui/button";
import {
  ChatSheet as BaseChatSheet,
  ChatSheetContent,
} from "../../ui/chat/chat-sheet";
import { useChat } from "./ChatProvider";
import ExtendedChatHistory from "./ExtendedChatHistory";
import { ReflectionBar } from "./ReflectionBar"; // [tahashika]

interface ChatSheetProps {
  isOpen: boolean;
  onClose: () => void;
  onSendMessage?: (message: string) => void;
  isDesktop?: boolean;
  disabled?: boolean;
  disabledMessage?: string;
}

export const ChatSheet: React.FC<ChatSheetProps> = ({
  isOpen,
  onClose,
  onSendMessage,
  isDesktop = false,
  disabled = false,
  disabledMessage = "このテーマではコメントが無効化されています",
}) => {
  const { messages, addMessage } = useChat();
  const { siteConfig } = useSiteConfig(); // [tahashika]
  const [inputValue, setInputValue] = useState("");
  const [isSending, setIsSending] = useState(false);
  const { height } = useDraggable({
    minHeight: 400,
    maxHeight: window.innerHeight * 0.9,
    initialHeight: window.innerHeight * 0.75,
  });
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // Text that was already in the box when dictation started.
  const dictationBaseRef = useRef<string | null>(null);

  const resizeTextarea = () => {
    const textarea = inputRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 128)}px`;
    textarea.style.overflow = textarea.scrollHeight > 128 ? "auto" : "hidden";
  };

  const speech = useSpeechRecognition((text) => {
    if (dictationBaseRef.current === null) return;
    setInputValue(dictationBaseRef.current + text);
    requestAnimationFrame(resizeTextarea);
  });

  const startDictation = () => {
    const base = inputValue.trimEnd();
    dictationBaseRef.current = base ? `${base} ` : "";
    speech.start();
  };

  const toggleDictation = () => {
    if (speech.isListening) {
      speech.stop();
      return;
    }
    startDictation();
  };

  // [tahashika] はじめての人向けの体験
  const { step: tutorialStep, draft, fillDraft, notify } = useTutorial();
  useEffect(() => {
    if (isOpen && tutorialStep === "open") notify("chat-open");
  }, [isOpen, tutorialStep, notify]);
  useEffect(() => {
    if (!draft) return;
    setInputValue(draft.text);
    fillDraft(null); // 次に開くチャット欄にも入ってしまわないようにする
    requestAnimationFrame(() => {
      resizeTextarea();
      inputRef.current?.focus();
    });
  }, [draft, fillDraft]);
  // 体験の間は、暗い所や吹き出しを触ってもチャットを閉じない
  const keepOpen = (e: Event) => {
    if (tutorialStep) e.preventDefault();
  };

  // Switching mics while listening: stop, then resume with the new mic.
  const [restartPending, setRestartPending] = useState(false);
  const handleDeviceChange = (deviceId: string) => {
    speech.setSelectedDeviceId(deviceId);
    if (speech.isListening) {
      setRestartPending(true);
      speech.stop();
    }
  };
  useEffect(() => {
    if (restartPending && !speech.isListening) {
      setRestartPending(false);
      startDictation();
    }
  });

  // Stop dictation when the chat is closed.
  useEffect(() => {
    if (!isOpen) {
      dictationBaseRef.current = null;
      speech.cancel();
    }
  }, [isOpen, speech.cancel]);

  useEffect(() => {
    if (!isSending && isOpen && inputRef.current && !disabled) {
      inputRef.current.focus();
    }
  }, [isSending, isOpen, disabled]);

  const handleSendMessage = () => {
    if (inputValue.trim() && !isSending) {
      setIsSending(true);

      const message = inputValue;
      setInputValue("");
      dictationBaseRef.current = null;
      speech.cancel();

      // Reset textarea height
      if (inputRef.current) {
        inputRef.current.style.height = "48px";
      }

      if (onSendMessage) {
        try {
          onSendMessage(message);
          setTimeout(() => {
            setIsSending(false);
          }, 1000);
        } catch (error) {
          console.error("Error sending message:", error);
          setIsSending(false);
        }
      } else {
        addMessage(message, "user");
        setTimeout(() => {
          setIsSending(false);
        }, 1000);
      }
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    // Typing while dictating: keep what was typed and stop listening.
    if (speech.isListening || speech.isRequestingPermission) {
      dictationBaseRef.current = null;
      speech.cancel();
    }
    setInputValue(e.target.value);
    // Auto-resize textarea
    const textarea = e.target;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 128)}px`;
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // IME の変換を確定する Enter では送信しない
    if (
      e.key === "Enter" &&
      !e.shiftKey &&
      !isSending &&
      !isImeKeyDown(e.nativeEvent)
    ) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const renderMicButton = () =>
    speech.isSupported ? (
      <Button
        type="button"
        onClick={toggleDictation}
        disabled={isSending || speech.isRequestingPermission}
        aria-label={speech.isListening ? "音声入力を止める" : "音声で入力する"}
        title={speech.isListening ? "音声入力を止める" : "音声で入力する"}
        className={`rounded-lg h-10 px-3 gap-1.5 flex items-center justify-center shadow-sm flex-shrink-0 text-sm font-bold ${
          speech.isListening
            ? "bg-red-500 hover:bg-red-600 text-white animate-pulse"
            : "bg-white hover:bg-blue-50 text-blue-600 border-2 border-blue-500"
        }`}
      >
        {speech.isListening ? (
          <>
            <Square className="!h-5 !w-5 fill-current" />
            止める
          </>
        ) : speech.isRequestingPermission ? (
          <>
            <Loader2 className="!h-6 !w-6 animate-spin" />
            許可待ち
          </>
        ) : (
          <>
            <Mic className="!h-6 !w-6" strokeWidth={2.5} />
            音声入力
          </>
        )}
      </Button>
    ) : null;

  const renderMicSelector = () => {
    if (!speech.canSelectDevice || speech.devices.length === 0) return null;
    const value = speech.devices.some(
      (d) => d.deviceId === speech.selectedDeviceId
    )
      ? speech.selectedDeviceId
      : "";
    return (
      <label className="flex items-center gap-1.5 px-4 pb-2 text-xs text-gray-600">
        <Mic className="h-3.5 w-3.5 flex-shrink-0" />
        <span className="flex-shrink-0">マイク:</span>
        <select
          value={value}
          onChange={(e) => handleDeviceChange(e.target.value)}
          disabled={isSending || speech.isRequestingPermission}
          className="min-w-0 flex-1 truncate rounded border border-gray-300 bg-white px-1.5 py-1 text-xs text-gray-700 focus:outline-none focus:ring-1 focus:ring-blue-400"
        >
          <option value="">既定のマイク（パソコンの設定どおり）</option>
          {speech.devices.map((d) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label}
            </option>
          ))}
        </select>
      </label>
    );
  };

  const renderSpeechStatus = () =>
    speech.error ? (
      <p className="px-4 pb-1 text-xs text-red-600">{speech.error}</p>
    ) : speech.isRequestingPermission ? (
      <p className="px-4 pb-1 text-xs text-blue-600">
        ブラウザの表示で「マイクの使用を許可」を選んでください
      </p>
    ) : speech.isListening ? (
      <p className="px-4 pb-1 text-xs text-red-600">
        聞き取り中… 話し終わったら「止める」を押して、↑で送信
      </p>
    ) : null;

  // [tahashika] 対象年齢と、書いた内容の扱い
  const renderNotice = () => (
    <p className="px-1 pt-2 text-xs leading-relaxed text-gray-600">
      {siteConfig?.adultsOnly && "18歳以上の方が対象です。"}
      内容は AI がまとめて公開するので、名前や連絡先は書かないでください。
    </p>
  );

  const renderDisabledState = () => (
    <div className="p-4 bg-gray-100 text-gray-500 text-center border-t">
      <p>{disabledMessage}</p>
    </div>
  );

  // For desktop view, we don't use the sheet component
  if (isDesktop) {
    return (
      <div
        data-tutorial="chat"
        className="flex flex-col h-full bg-gradient-to-br from-[#E1EAFB] to-[#E5F5F7]"
      >
        {/* AI Chat Header - Fixed at top */}
        <div className="flex items-center gap-2 p-3 bg-white border-b border-gray-200 flex-shrink-0">
          <div className="flex items-center justify-center">
            <Bot className="w-6 h-6 text-blue-500" />
          </div>
          <h2 className="text-base font-semibold text-gray-800">
            AIチャット対話
          </h2>
        </div>

        {/* Chat Messages Area - Scrollable middle section */}
        <div className="flex-1 overflow-auto px-3 py-2 space-y-2">
          <ExtendedChatHistory messages={messages} />
        </div>

        {/* Input Area - Fixed at bottom */}
        <div className="flex-shrink-0 bg-gradient-to-br from-[#E1EAFB] to-[#E5F5F7] border-t border-gray-200">
          {!disabled && <ReflectionBar activity={messages.length} />}
          {disabled ? (
            renderDisabledState()
          ) : (
            <div className="px-4 pb-4 pt-2">
              <div
                data-tutorial="chat-input"
                className="bg-white rounded-2xl border border-gray-400 pb-3"
              >
                <textarea
                  value={inputValue}
                  onChange={handleInputChange}
                  onKeyDown={handleKeyDown}
                  placeholder="ここに入力"
                  className="w-full px-4 py-3 bg-white border-0 rounded-2xl focus:outline-none text-base resize-none min-h-12 max-h-32 text-gray-700 placeholder-gray-400"
                  disabled={isSending}
                  rows={1}
                  style={{ height: "48px", overflow: "hidden" }}
                  ref={inputRef}
                />
                {renderMicSelector()}
                {renderSpeechStatus()}
                <div className="flex flex-wrap justify-between items-end gap-y-2 px-3">
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-gray-600 border-gray-300 hover:bg-gray-50 rounded-full px-3 py-1 text-xs h-7 font-medium"
                      onClick={() => onSendMessage?.("論点を変える")}
                    >
                      論点を変える
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-gray-600 border-gray-300 hover:bg-gray-50 rounded-full px-3 py-1 text-xs h-7 font-medium"
                      onClick={() => onSendMessage?.("対話を終わる")}
                    >
                      対話を終わる
                    </Button>
                  </div>
                  <div className="flex gap-2 ml-auto">
                    {renderMicButton()}
                    <Button
                      onClick={handleSendMessage}
                      className="bg-blue-500 hover:bg-blue-600 text-white rounded-lg w-10 h-10 flex items-center justify-center text-xl font-bold shadow-sm flex-shrink-0"
                      disabled={!inputValue.trim() || isSending}
                    >
                      {isSending ? (
                        <Loader2 className="h-5 w-5 animate-spin" />
                      ) : (
                        "↑"
                      )}
                    </Button>
                  </div>
                </div>
              </div>
              {renderNotice()}
            </div>
          )}
        </div>
      </div>
    );
  }

  // Mobile view uses the sheet component
  return (
    <BaseChatSheet open={isOpen} onOpenChange={onClose}>
      <ChatSheetContent
        data-tutorial="chat"
        onInteractOutside={keepOpen}
        onEscapeKeyDown={keepOpen}
        className="p-0 h-auto rounded-t-xl overflow-hidden bg-gradient-to-br from-[#E1EAFB] to-[#E5F5F7] flex flex-col"
        style={{ height: `${height}px` }}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          if (!disabled) inputRef.current?.focus();
        }}
      >
        {/* AI Chat Header - Fixed at top */}
        <div className="flex items-center gap-2 p-3 bg-white border-b border-gray-200 flex-shrink-0">
          <div className="flex items-center justify-center">
            <Bot className="w-6 h-6 text-blue-500" />
          </div>
          <h2 className="text-base font-semibold text-gray-800">
            AIチャット対話
          </h2>
        </div>

        {/* Chat Messages Area - Scrollable middle section */}
        <div className="flex-1 overflow-auto px-3 py-2 space-y-2">
          <ExtendedChatHistory messages={messages} />
        </div>

        {/* Input Area - Fixed at bottom */}
        <div className="flex-shrink-0 bg-gradient-to-br from-[#E1EAFB] to-[#E5F5F7] border-t border-gray-200">
          {!disabled && <ReflectionBar activity={messages.length} />}
          {disabled ? (
            renderDisabledState()
          ) : (
            <div className="px-4 pb-4 pt-2">
              <div
                data-tutorial="chat-input"
                className="bg-white rounded-2xl border border-gray-400 pb-3"
              >
                <textarea
                  value={inputValue}
                  onChange={handleInputChange}
                  onKeyDown={handleKeyDown}
                  placeholder="ここに入力"
                  className="w-full px-4 py-3 bg-white border-0 rounded-2xl focus:outline-none text-base resize-none min-h-12 max-h-32 text-gray-700 placeholder-gray-400"
                  disabled={isSending}
                  rows={1}
                  style={{ height: "48px", overflow: "hidden" }}
                  ref={inputRef}
                />
                {renderMicSelector()}
                {renderSpeechStatus()}
                <div className="flex flex-wrap justify-between items-end gap-y-2 px-3">
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-gray-600 border-gray-300 hover:bg-gray-50 rounded-full px-3 py-1 text-xs h-7 font-medium"
                      onClick={() => onSendMessage?.("論点を変える")}
                    >
                      論点を変える
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-gray-600 border-gray-300 hover:bg-gray-50 rounded-full px-3 py-1 text-xs h-7 font-medium"
                      onClick={() => onSendMessage?.("対話を終わる")}
                    >
                      対話を終わる
                    </Button>
                  </div>
                  <div className="flex gap-2 ml-auto">
                    {renderMicButton()}
                    <Button
                      onClick={handleSendMessage}
                      className="bg-blue-500 hover:bg-blue-600 text-white rounded-lg w-10 h-10 flex items-center justify-center text-xl font-bold shadow-sm flex-shrink-0"
                      disabled={!inputValue.trim() || isSending}
                    >
                      {isSending ? (
                        <Loader2 className="h-5 w-5 animate-spin" />
                      ) : (
                        "↑"
                      )}
                    </Button>
                  </div>
                </div>
              </div>
              {renderNotice()}
            </div>
          )}
        </div>
      </ChatSheetContent>
    </BaseChatSheet>
  );
};
