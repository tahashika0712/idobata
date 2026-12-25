import { useCallback, useEffect, useRef, useState } from "react";

// Minimal typings for the Web Speech API (not in lib.dom for all TS versions).
interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionErrorEventLike {
  error: string;
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  // audioTrack: Chromium desktop 135+ only; other browsers ignore it.
  start: (audioTrack?: MediaStreamTrack) => void;
  stop: () => void;
  abort: () => void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/**
 * Whether SpeechRecognition.start(audioTrack) is honored. It can't be
 * feature-detected (unsupported browsers silently ignore the argument), so
 * check for desktop Chromium 135+.
 */
function supportsAudioTrackInput(): boolean {
  if (typeof navigator === "undefined") return false;
  const uaData = (
    navigator as unknown as {
      userAgentData?: {
        mobile: boolean;
        brands: { brand: string; version: string }[];
      };
    }
  ).userAgentData;
  if (!uaData || uaData.mobile) return false;
  const chromium = uaData.brands.find((b) => b.brand === "Chromium");
  return !!chromium && Number.parseInt(chromium.version, 10) >= 135;
}

export interface MicDevice {
  deviceId: string;
  label: string;
}

const DEVICE_STORAGE_KEY = "idobata.micDeviceId";

const ERROR_MESSAGES: Record<string, string> = {
  "not-allowed":
    "マイクの使用が許可されていません。ブラウザの設定でマイクを許可してください。",
  "service-not-allowed": "このブラウザでは音声認識を使えません。",
  "audio-capture": "マイクが見つかりません。",
  network: "音声認識サービスに接続できませんでした。",
};

function stopStream(stream: MediaStream | null) {
  if (!stream) return;
  for (const track of stream.getTracks()) track.stop();
}

/**
 * Browser speech-to-text. `onText` receives the full recognized text of the
 * current session (final + interim) every time it changes.
 */
export function useSpeechRecognition(onText: (text: string) => void) {
  const [isSupported] = useState(() => getRecognitionCtor() !== null);
  const [canSelectDevice] = useState(
    () => getRecognitionCtor() !== null && supportsAudioTrackInput()
  );
  const [isListening, setIsListening] = useState(false);
  const [isRequestingPermission, setIsRequestingPermission] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [devices, setDevices] = useState<MicDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceIdState] = useState<string>(() => {
    try {
      return localStorage.getItem(DEVICE_STORAGE_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const selectedDeviceIdRef = useRef(selectedDeviceId);
  selectedDeviceIdRef.current = selectedDeviceId;

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;

  // Bumped whenever a pending start must be abandoned (stop/cancel/unmount).
  const requestIdRef = useRef(0);

  const setSelectedDeviceId = useCallback((deviceId: string) => {
    setSelectedDeviceIdState(deviceId);
    try {
      if (deviceId) localStorage.setItem(DEVICE_STORAGE_KEY, deviceId);
      else localStorage.removeItem(DEVICE_STORAGE_KEY);
    } catch {
      // Storage unavailable (private mode etc.): keep the choice in memory.
    }
  }, []);

  // Device names are only visible after mic permission has been granted.
  const refreshDevices = useCallback(async () => {
    if (!canSelectDevice || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const mics = list
        .filter(
          (d) =>
            d.kind === "audioinput" &&
            d.label &&
            d.deviceId !== "default" &&
            d.deviceId !== "communications"
        )
        .map((d) => ({ deviceId: d.deviceId, label: d.label }));
      setDevices(mics);
    } catch {
      setDevices([]);
    }
  }, [canSelectDevice]);

  useEffect(() => {
    if (!canSelectDevice || !navigator.mediaDevices) return;
    navigator.permissions
      ?.query({ name: "microphone" as PermissionName })
      .then((status) => {
        if (status.state === "granted") refreshDevices();
      })
      .catch(() => {});
    navigator.mediaDevices.addEventListener("devicechange", refreshDevices);
    return () =>
      navigator.mediaDevices.removeEventListener(
        "devicechange",
        refreshDevices
      );
  }, [canSelectDevice, refreshDevices]);

  const stop = useCallback(() => {
    requestIdRef.current++;
    recognitionRef.current?.stop();
  }, []);

  // Stop immediately and discard anything not yet delivered.
  const cancel = useCallback(() => {
    requestIdRef.current++;
    recognitionRef.current?.abort();
  }, []);

  const start = useCallback(async () => {
    const Ctor = getRecognitionCtor();
    if (!Ctor || recognitionRef.current) return;
    setError(null);
    const requestId = ++requestIdRef.current;

    // Ask for microphone access explicitly so the browser always shows its
    // permission prompt before anything is recorded.
    let stream: MediaStream | null = null;
    if (navigator.mediaDevices?.getUserMedia) {
      setIsRequestingPermission(true);
      try {
        const deviceId = canSelectDevice ? selectedDeviceIdRef.current : "";
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: deviceId ? { deviceId: { exact: deviceId } } : true,
          });
        } catch (err) {
          // The chosen mic was unplugged: fall back to the default one.
          if (
            deviceId &&
            err instanceof DOMException &&
            (err.name === "OverconstrainedError" ||
              err.name === "NotFoundError")
          ) {
            setSelectedDeviceId("");
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          } else {
            throw err;
          }
        }
      } catch (err) {
        if (requestId === requestIdRef.current) {
          const name = err instanceof DOMException ? err.name : "";
          setError(
            name === "NotAllowedError" || name === "SecurityError"
              ? ERROR_MESSAGES["not-allowed"]
              : name === "NotFoundError"
                ? ERROR_MESSAGES["audio-capture"]
                : "マイクを使用できませんでした。"
          );
        }
        return;
      } finally {
        setIsRequestingPermission(false);
      }
      refreshDevices();
    }
    if (requestId !== requestIdRef.current || recognitionRef.current) {
      stopStream(stream);
      return;
    }
    // Only keep the mic open when it is handed to the recognizer.
    if (!canSelectDevice) {
      stopStream(stream);
      stream = null;
    }

    const recognition = new Ctor();
    recognition.lang = "ja-JP";
    recognition.continuous = true;
    recognition.interimResults = true;

    let finalText = "";
    recognition.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const result = e.results[i];
        if (result.isFinal) finalText += result[0].transcript;
        else interim += result[0].transcript;
      }
      onTextRef.current(finalText + interim);
    };
    recognition.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      setError(ERROR_MESSAGES[e.error] ?? "音声認識でエラーが発生しました。");
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      stopStream(streamRef.current);
      streamRef.current = null;
      setIsListening(false);
    };

    recognitionRef.current = recognition;
    streamRef.current = stream;
    try {
      const track = stream?.getAudioTracks()[0];
      if (track) recognition.start(track);
      else recognition.start();
      setIsListening(true);
    } catch {
      recognitionRef.current = null;
      stopStream(streamRef.current);
      streamRef.current = null;
      setError("音声認識を開始できませんでした。");
    }
  }, [canSelectDevice, refreshDevices, setSelectedDeviceId]);

  useEffect(
    () => () => {
      requestIdRef.current++;
      recognitionRef.current?.abort();
      stopStream(streamRef.current);
    },
    []
  );

  return {
    isSupported,
    canSelectDevice,
    devices,
    selectedDeviceId,
    setSelectedDeviceId,
    isListening,
    isRequestingPermission,
    error,
    start,
    stop,
    cancel,
  };
}
