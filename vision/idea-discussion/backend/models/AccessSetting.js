// [tahashika] 管理画面「公開・アクセス設定」（上流には無い追加）。サイト全体で 1 件だけ持つ。
import mongoose from "mongoose";

const profileSchema = new mongoose.Schema(
  {
    chatPerIpPerMinute: Number, // 同じ回線（IP）からのチャット送信。0 = 制限なし
    chatPerUserPerMinute: Number, // 1 人（端末の userId）あたり。0 = 制限なし
    // 2 段階目：1 時間の送信がこの回数を超えたら、heavyBlockMinutes 分のあいだ送れなくする。0 = 使わない
    heavyPerIpPerHour: Number,
    heavyPerUserPerHour: Number,
    heavyBlockMinutes: Number,
    topPageCacheSeconds: Number, // トップページのデータを使い回す秒数。0 = 使い回さない
  },
  { _id: false }
);

const accessSettingSchema = new mongoose.Schema(
  {
    key: { type: String, default: "global", unique: true },
    mode: { type: String, enum: ["normal", "event"], default: "normal" },
    eventUntil: { type: Date, default: null }, // この時刻を過ぎたら自動で通常に戻る。null = 手動で戻すまで
    searchIndex: { type: Boolean, default: true }, // 利用者画面を検索エンジンに載せるか
    normal: { type: profileSchema, default: undefined },
    event: { type: profileSchema, default: undefined },
    // 参加者のボタンによるレポートの作り直し。イベント中はモードに関係なく使えない
    reflection: {
      minOpinions: Number, // 未反映の自分の意見がこの数たまると押せる
      questionsPerDay: Number, // サイト全体で 1 日に作り直す論点の数。0 = ボタンを出さない
    },
  },
  { timestamps: true }
);

export default mongoose.model("AccessSetting", accessSettingSchema);
