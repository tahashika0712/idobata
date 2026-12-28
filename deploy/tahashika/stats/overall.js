// これまでの累計。サイトに出ている数字と合うように、公開中のテーマの分だけを数える（非公開のテスト用テーマは含めない）
export async function countOverall(db) {
  const themes = await db
    .collection("themes")
    .find({ isActive: true }, { projection: { _id: 1 } })
    .toArray();
  const inThemes = { themeId: { $in: themes.map((t) => t._id) } };
  const questions = await db
    .collection("sharpquestions")
    .find(inThemes, { projection: { _id: 1 } })
    .toArray();

  const [chat] = await db
    .collection("chatthreads")
    .aggregate([
      { $match: inThemes },
      { $unwind: "$messages" },
      { $match: { "messages.role": "user" } },
      {
        $group: {
          _id: null,
          messages: { $sum: 1 },
          users: { $addToSet: "$userId" },
        },
      },
      { $project: { messages: 1, chatters: { $size: "$users" } } },
    ])
    .toArray();
  const [problems, solutions, likes] = await Promise.all([
    db.collection("problems").countDocuments(inThemes),
    db.collection("solutions").countDocuments(inThemes),
    // 論点の「注目」だけを数える
    db
      .collection("likes")
      .countDocuments({
        targetType: "question",
        targetId: { $in: questions.map((q) => q._id) },
      }),
  ]);
  return {
    messages: chat?.messages ?? 0,
    chatters: chat?.chatters ?? 0,
    opinions: problems + solutions,
    likes,
  };
}
