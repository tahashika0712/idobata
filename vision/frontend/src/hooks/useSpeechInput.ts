import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type SpeechRecognitionLike,
  detectSpeechSupport,
  speechErrorMessage,
  splitTranscript,
} from "../lib/speechInput";

interface UseSpeechInputOptions {
  lang?: string;
  /** 聞き取った文（確定分＋認識途中の分）が変わるたびに呼ばれる */
  onTranscript: (spoken: string) => void;
}

/**
 * マイクボタン1つで使う音声入力。
 * - start: 聞き取りを始める
 * - stop: 聞き取りを終える。話し終わりの部分が確定するまで結果を受け取る（語尾が欠けないように）
 * - cancel: すぐに打ち切り、以後の結果を捨てる（送信直後に入力欄が再び埋まらないように）
 * 一定時間黙っているとブラウザ側で自動的に終わる。
 */
export function useSpeechInput({
  lang = "ja-JP",
  onTranscript,
}: UseSpeechInputOptions) {
  const support = useMemo(
    () =>
      detectSpeechSupport(typeof window === "undefined" ? undefined : window),
    []
  );
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;

  const cancel = useCallback(() => {
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    setListening(false);
    if (recognition) {
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      recognition.abort();
    }
  }, []);

  const stop = useCallback(() => {
    setListening(false);
    recognitionRef.current?.stop();
  }, []);

  const start = useCallback(() => {
    // strictNullChecks が無効なので true/false では型が絞れない。プロパティの有無で絞る
    if (!("Recognition" in support)) {
      setError(support.reason);
      return;
    }
    cancel();
    setError(null);
    const recognition = new support.Recognition();
    recognition.lang = lang;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      if (recognitionRef.current !== recognition) return;
      const { final, interim } = splitTranscript(event.results);
      onTranscriptRef.current(final + interim);
    };
    recognition.onerror = (event) => {
      if (recognitionRef.current !== recognition) return;
      const message = speechErrorMessage(event.error);
      if (message) setError(message);
    };
    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return;
      recognitionRef.current = null;
      setListening(false);
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setListening(true);
    } catch (e) {
      console.error("Speech recognition failed to start:", e);
      recognitionRef.current = null;
      setError("音声入力を開始できませんでした。もう一度お試しください");
    }
  }, [cancel, lang, support]);

  const toggle = useCallback(() => {
    if (listening) stop();
    else start();
  }, [listening, start, stop]);

  useEffect(() => cancel, [cancel]);

  return {
    supported: support.supported,
    listening,
    error,
    clearError: () => setError(null),
    start,
    stop,
    cancel,
    toggle,
  };
}
