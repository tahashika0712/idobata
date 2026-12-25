// [tahashika] 課題点・解決策・重要論点のカードに添える絵文字。
// 意見の抽出や論点の生成のときに AI に一緒に選ばせて保存する（表示のたびに選び直さないので、費用がほとんど増えない）。

const ONE_EMOJI = /^\p{RGI_Emoji}$/v;

// 絵文字ちょうど 1 つでなければ undefined（無いときは絵文字なしで表示する）。
// 🛡 や ⚖ のように、末尾の異体字セレクタ（U+FE0F）が省かれて返ることがあるので、補って確かめる
export function readEmoji(value) {
  if (typeof value !== "string") return undefined;
  const emoji = value.trim();
  return [emoji, `${emoji}\uFE0F`].find((e) => ONE_EMOJI.test(e));
}

export const EMOJI_RULES = `絵文字の選び方（emoji）:
- 内容が一目で思い浮かぶ絵文字を、ちょうど1つ選ぶ。物・場所・乗り物・道具など、具体的なものを優先する
- 顔の表情、国旗、宗教や政党を連想させるものは使わない
- 病気・障害・災害・貧困などの重い話題では、からかっているように見えるものを避ける`;
