// [tahashika] 参加者の発言がある会話だけを選ぶ条件（上流には無い追加）
// ページを開いただけでも空の会話が作られるので、件数や人数を数えるときに付ける
export const spokenOnly = { "messages.role": "user" };
