// [tahashika] 絵文字がまだ無い課題点・解決策に、AI で絵文字を選んで保存する（最初に 1 回だけ使う）。
//   node scripts/fillOpinionEmojis.js <テーマID> [--write]
// --write を付けなければ、選んだ結果を出すだけで保存しない。絵文字のほかは何も変えない。
import mongoose from "mongoose";
import Problem from "../models/Problem.js";
import Solution from "../models/Solution.js";
import { callLLM } from "../services/llmService.js";
import { EMOJI_RULES, readEmoji } from "../services/opinionEmoji.js";

const [themeId, flag] = process.argv.slice(2);
if (!mongoose.isObjectIdOrHexString(themeId)) {
  throw new Error("テーマの ID を指定してください");
}
await mongoose.connect(process.env.MONGODB_URI);

const items = [];
for (const Model of [Problem, Solution]) {
  const found = await Model.find({ themeId, emoji: null }).lean();
  items.push(...found.map(({ _id, statement }) => ({ Model, _id, statement })));
}

const picks = [];
for (let start = 0; start < items.length; start += 40) {
  const batch = items.slice(start, start + 40);
  const result = await callLLM(
    [
      {
        role: "user",
        content: `次の意見のそれぞれに、絵文字を選んでください。

${EMOJI_RULES}
- なるべく、ほかの意見と違う絵文字にする

意見:
${batch.map((item, i) => `${i}: ${item.statement}`).join("\n")}

JSON だけで答えてください: {"emojis": [{"index": 0, "emoji": "🚌"}]}`,
      },
    ],
    true
  );
  for (const { index, emoji } of result?.emojis ?? []) {
    const item = batch[index];
    if (item && readEmoji(emoji)) {
      picks.push({ ...item, emoji: readEmoji(emoji) });
    }
  }
}

for (const { Model, _id, emoji, statement } of picks) {
  if (flag === "--write") {
    // 更新日時も変えない（意見の内容は変わっていないため）
    await Model.updateOne(
      { _id, emoji: null },
      { $set: { emoji } },
      { timestamps: false }
    );
  }
  console.log(JSON.stringify({ id: String(_id), emoji, statement }));
}
console.log(
  `${items.length} 件中 ${picks.length} 件を${flag === "--write" ? "保存した" : "選んだ（保存していない）"}`
);
await mongoose.disconnect();
