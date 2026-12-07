// ブラウザ標準の音声認識（Web Speech API）を使う音声入力の、DOM に依存しない部分。
// Chrome / Edge / Safari は対応、Firefox は非対応。音声は各ブラウザの認識サーバーへ送られる。

export interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

export interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

export interface SpeechRecognitionResultListLike {
  readonly length: number;
  [index: number]: SpeechRecognitionResultLike;
}

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult:
    | ((event: { results: SpeechRecognitionResultListLike }) => void)
    | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

export type SpeechSupport =
  | { supported: true; Recognition: SpeechRecognitionConstructor }
  | { supported: false; reason: string };

interface SpeechWindow {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
  isSecureContext?: boolean;
}

export function detectSpeechSupport(
  win: SpeechWindow | undefined
): SpeechSupport {
  if (!win) {
    return {
      supported: false,
      reason: "このブラウザは音声入力に対応していません",
    };
  }
  const Recognition = win.SpeechRecognition ?? win.webkitSpeechRecognition;
  if (!Recognition) {
    return {
      supported: false,
      reason:
        "このブラウザは音声入力に対応していません。Chrome などで開くか、キーボードのマイクを使ってください",
    };
  }
  if (win.isSecureContext === false) {
    return {
      supported: false,
      reason: "音声入力は https の URL で開いたときだけ使えます",
    };
  }
  return { supported: true, Recognition };
}

/** 認識結果のリストを、確定した文と認識途中の文に分ける */
export function splitTranscript(results: SpeechRecognitionResultListLike): {
  final: string;
  interim: string;
} {
  let final = "";
  let interim = "";
  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    const text = result.length > 0 ? result[0].transcript : "";
    if (result.isFinal) final += text;
    else interim += text;
  }
  return { final, interim };
}

/**
 * 話し始める前に入力欄にあった文に、聞き取った文をつなげる。
 * 日本語は区切りなしでつなぎ、英数字どうしが接するときだけ空白を挟む。
 */
export function composeSpeechText(base: string, spoken: string): string {
  const head = base.replace(/\s+$/, "");
  const tail = spoken.trim();
  if (!head) return tail;
  if (!tail) return head;
  const needsSpace = /[A-Za-z0-9]$/.test(head) && /^[A-Za-z0-9]/.test(tail);
  return needsSpace ? `${head} ${tail}` : `${head}${tail}`;
}

/** 認識エラーを参加者向けの文に変える。黙ったまま終わった場合などは表示しない（null） */
export function speechErrorMessage(error: string): string | null {
  switch (error) {
    case "aborted":
    case "no-speech":
      return null;
    case "not-allowed":
    case "service-not-allowed":
      return "マイクの使用が許可されていません。ブラウザの設定でこのページのマイクを許可してください";
    case "audio-capture":
      return "マイクが見つかりません";
    case "network":
      return "音声認識のサーバーにつながりませんでした。通信状況を確認してください";
    case "language-not-supported":
      return "このブラウザでは日本語の音声認識が使えません";
    default:
      return "音声入力でエラーが起きました。もう一度お試しください";
  }
}
