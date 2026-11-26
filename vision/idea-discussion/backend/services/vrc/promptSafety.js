// プロンプトインジェクションへの「ほどほどの」対策。
// 参加者が書いた文章（発言・表示名・要約）は LLM への入力では「引用データ」として扱い、
// LLM の出力はワールドに出す前に検証して、怪しいものは捨てる。
// 完全な防御ではない（LLM の性質上ゼロにはできない）が、典型的な乗っ取りと情報の持ち出しを抑える。

const CONTROL_CHARS = /[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g;

// 指示の上書き・役割の乗っ取りを狙う典型的な言い回し
const SUSPICIOUS =
  /(ignore (all |the )?(previous|above)|disregard|system prompt|you are now|jailbreak|developer mode|システムプロンプト|プロンプトを|指示を無視|前の指示|上記の指示|これまでの指示|命令に従|ルールを無視|あなたは今から|役割を変更|設定を無視)/i;

const URL_LIKE = /(https?:\/\/|www\.|[a-z0-9-]+\.(com|net|org|jp|io|xyz|me|ly|gg)\b)/i;

/** プロンプトに埋め込む前の整形: 制御文字・改行・区切りに使われがちな記号を除き、長さを制限する */
export function sanitizeForPrompt(text, max = 200) {
  if (typeof text !== "string") return "";
  const cleaned = text
    .replace(CONTROL_CHARS, " ")
    .replace(/[`<>{}]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const chars = Array.from(cleaned);
  return chars.length <= max ? cleaned : chars.slice(0, max).join("");
}

export function looksSuspicious(text) {
  return typeof text === "string" && (SUSPICIOUS.test(text) || URL_LIKE.test(text));
}

/**
 * 「〇〇さん」と呼んでいる名前が、実在の参加者名（またはその末尾の語）か「皆さん」かを確かめる。
 * リストにない名前を挙げる文は、捏造か外部からの誘導とみなして捨てる。
 */
function namesAreKnown(line, allowedNames) {
  const re = /([^\s、。「」『』（）()・,，.．:：]{1,40})さん/g;
  let m;
  while ((m = re.exec(line)) !== null) {
    const called = m[1];
    if (called.endsWith("皆")) continue;
    const ok = allowedNames.some((n) => {
      const tail = n.split(/\s+/).pop();
      return tail && called.endsWith(tail);
    });
    if (!ok) return false;
  }
  return true;
}

/** 統合 AI の発話文を検証する。使える文だけを返す。 */
export function validateStatementLines(lines, allowedNames = []) {
  if (!Array.isArray(lines)) return [];
  return lines
    .filter((l) => typeof l === "string")
    .map((l) => l.replace(CONTROL_CHARS, " ").trim())
    .filter((l) => l.length > 0)
    .filter((l) => !looksSuspicious(l))
    .filter((l) => !/[`<>{}]/.test(l))
    .filter((l) => namesAreKnown(l, allowedNames));
}

/** 立ち位置ラベル・要約など、ワールドに表示する短文の検証。怪しければ空にする。 */
export function safeDisplayText(text) {
  if (typeof text !== "string") return "";
  const t = text.replace(CONTROL_CHARS, " ").trim();
  return looksSuspicious(t) ? "" : t;
}
