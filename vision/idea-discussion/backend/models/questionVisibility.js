// [tahashika] 重要論点の表示・非表示（上流には無い追加）
// 論点を作り直すと、前の論点は消さずに hiddenAt を入れて参加者に見せない。
// hiddenAt を持たない既存の論点は表示中として扱う（null の検索は、項目が無いものにも一致する）。
export const visibleOnly = { hiddenAt: null };
