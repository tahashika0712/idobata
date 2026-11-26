import { buildMockSynthesis } from "./synthesisService.js";
import { VRC_LIMITS, clamp, getAxisLabels, truncate } from "./vrcConfig.js";

/**
 * GET /api/vrc/world-state のレスポンスを組み立てる純粋関数群。
 * スキーマを変更したら unity-vrc-world の DemocracyVisualizer.cs も同時に更新すること。
 */

export function toKeyIssue(question, supportCount) {
  const title = truncate(question.questionText || "", VRC_LIMITS.maxIssueTitle);
  const summarySource = question.tagLine || question.questionText || "";
  return {
    id: String(question._id ?? question.id ?? ""),
    title,
    summary: truncate(summarySource, VRC_LIMITS.maxIssueSummary),
    supportCount: Math.max(0, Math.round(Number(supportCount) || 0)),
  };
}

/**
 * いどばたの意見まとめレポート（ReportExample）をホワイトボード表示用に縮める。
 * question は対応する SharpQuestion（tagLine があれば見出しに使う）。
 */
export function toReport(report, question) {
  const items = (report?.issues || [])
    .slice(0, VRC_LIMITS.maxReportItems)
    .map((it) => ({
      title: truncate(it?.title || "", VRC_LIMITS.maxReportItemTitle),
      description: truncate(it?.description || "", VRC_LIMITS.maxReportItemDesc),
    }));
  return {
    questionId: String(question?._id ?? report?.questionId ?? ""),
    question: truncate(
      question?.tagLine || question?.questionText || "",
      VRC_LIMITS.maxReportQuestion
    ),
    introduction: truncate(report?.introduction || "", VRC_LIMITS.maxReportIntro),
    items,
  };
}

/** 4象限でクラスタIDを決める（0: X-/Z-, 1: X+/Z-, 2: X-/Z+, 3: X+/Z+） */
export function quadrantCluster(posX, posZ) {
  return (posX >= 0 ? 1 : 0) + (posZ >= 0 ? 2 : 0);
}

export function toParticipant(state) {
  const posX = clamp(state.posX, -1, 1);
  const posZ = clamp(state.posZ, -1, 1);
  return {
    vrcDisplayName: truncate(
      state.vrcDisplayName || "",
      VRC_LIMITS.maxDisplayName
    ),
    stanceLabel: truncate(state.stanceLabel || "", VRC_LIMITS.maxStanceLabel),
    shortSummary: truncate(
      state.shortSummary || "",
      VRC_LIMITS.maxShortSummary
    ),
    clusterId: quadrantCluster(posX, posZ),
    posX,
    posY: clamp(state.posY, -0.5, 0.5),
    posZ,
  };
}

/** 同じ表示名が複数あれば最新（配列の先頭側）だけ残す。states は updatedAt 降順を想定。 */
export function dedupeByDisplayName(states) {
  const seen = new Set();
  const result = [];
  for (const s of states) {
    const key = s.vrcDisplayName;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(s);
  }
  return result;
}

export function byteSize(obj) {
  return Buffer.byteLength(JSON.stringify(obj), "utf8");
}

/** 16KB を超える場合、レポート → 更新が古い参加者 → 論点の順に落として収める */
export function enforceSizeLimit(state, maxBytes = VRC_LIMITS.maxBytes) {
  const out = {
    ...state,
    participants: [...state.participants],
    reports: [...(state.reports || [])],
  };
  while (byteSize(out) > maxBytes && out.reports.length > 0) {
    out.reports.pop();
  }
  while (byteSize(out) > maxBytes && out.participants.length > 0) {
    out.participants.pop();
  }
  while (byteSize(out) > maxBytes && out.keyIssues.length > 0) {
    out.keyIssues = out.keyIssues.slice(0, -1);
  }
  return out;
}

export function buildWorldState({
  theme,
  questions = [],
  supportCounts = new Map(),
  participantStates = [],
  reportsByQuestionId = new Map(),
  synthesis = null,
  totalMessages = 0,
  participantCount,
  now = new Date(),
}) {
  const keyIssues = questions
    .map((q) => toKeyIssue(q, supportCounts.get(String(q._id)) ?? 0))
    .sort((a, b) => b.supportCount - a.supportCount)
    .slice(0, VRC_LIMITS.maxKeyIssues);

  // 支持数の多い問いのレポートから優先してホワイトボードに出す
  const questionById = new Map(questions.map((q) => [String(q._id), q]));
  const orderedIds = [
    ...keyIssues.map((k) => k.id),
    ...questions.map((q) => String(q._id)),
  ];
  const reports = [];
  for (const id of new Set(orderedIds)) {
    if (reports.length >= VRC_LIMITS.maxReports) break;
    const r = reportsByQuestionId.get(id);
    if (r) reports.push(toReport(r, questionById.get(id)));
  }

  const participants = dedupeByDisplayName(participantStates)
    .slice(0, VRC_LIMITS.maxParticipants)
    .map(toParticipant);

  return enforceSizeLimit({
    updatedAt: now.toISOString(),
    themeTitle: truncate(theme?.title || "", VRC_LIMITS.maxThemeTitle),
    axisLabels: getAxisLabels(),
    stats: {
      participantCount: participantCount ?? participants.length,
      totalMessages: Math.max(0, Math.round(totalMessages)),
    },
    keyIssues,
    participants,
    reports,
    synthesis,
  });
}

export function emptyWorldState(now = new Date()) {
  return {
    updatedAt: now.toISOString(),
    themeTitle: "",
    axisLabels: getAxisLabels(),
    stats: { participantCount: 0, totalMessages: 0 },
    keyIssues: [],
    participants: [],
    reports: [],
    synthesis: null,
  };
}

const MOCK_NAMES = [
  ["Aki", "技術活用推進派", "AIファシリテーションで少数意見も拾い上げるべき"],
  ["Ren", "慎重派", "導入前に透明性と説明責任のルールを先に決めたい"],
  ["Mio", "地域重視派", "顔の見える関係を壊さない範囲でデジタルを使う"],
  ["Sora", "自由重視派", "匿名で本音を言える場がまず必要だと思う"],
  ["Kai", "調和重視派", "多数決より合意形成のプロセスを丁寧にしたい"],
  ["Yuna", "実験推進派", "小さく試して効果を測るのが一番早い"],
  ["Taro", "現状維持派", "今の自治会の仕組みでも十分に回っている"],
  ["Hana", "教育重視派", "使いこなせる人を増やす支援を最優先に"],
];

/**
 * ?mock=1 用のダミーデータ。時間とともにゆっくり動くので Unity 側の Lerp 補間を確認できる。
 * count で人数を変えられる（最大32）。
 */
export function buildMockWorldState({ now = new Date(), count = 8 } = {}) {
  const n = Math.max(0, Math.min(VRC_LIMITS.maxParticipants, count));
  const t = now.getTime() / 1000;
  const participants = [];
  for (let i = 0; i < n; i++) {
    const [baseName, stanceLabel, shortSummary] =
      MOCK_NAMES[i % MOCK_NAMES.length];
    const name =
      i < MOCK_NAMES.length
        ? baseName
        : `${baseName}${Math.floor(i / MOCK_NAMES.length) + 1}`;
    const angle = (i / Math.max(1, n)) * Math.PI * 2 + t * 0.05;
    const radius = 0.35 + (0.45 * ((i * 37) % 10)) / 10;
    participants.push(
      toParticipant({
        vrcDisplayName: name,
        stanceLabel,
        shortSummary,
        posX: round3(Math.cos(angle) * radius),
        posY: round3(0.3 * Math.sin(t * 0.2 + i)),
        posZ: round3(Math.sin(angle) * radius),
      })
    );
  }

  return enforceSizeLimit({
    updatedAt: now.toISOString(),
    themeTitle: "AI時代の地域コミュニティと合意形成",
    axisLabels: getAxisLabels(),
    stats: { participantCount: n, totalMessages: n * 7 },
    keyIssues: [
      {
        id: "issue_1",
        title: "匿名性と責任のバランス",
        summary:
          "自由な発言を促す匿名性と、建設的な議論を保つ仕組みの両立が課題。",
        supportCount: 3,
      },
      {
        id: "issue_2",
        title: "AIファシリテーターの公平性",
        summary: "AIが論点を整理する際の偏りをどう検証し、誰が責任を持つか。",
        supportCount: 2,
      },
      {
        id: "issue_3",
        title: "デジタル格差への配慮",
        summary: "高齢者やデジタルに不慣れな住民が取り残されない参加方法。",
        supportCount: 2,
      },
      {
        id: "issue_4",
        title: "オンラインとオフラインの接続",
        summary: "仮想空間での議論結果を現実の意思決定にどう反映させるか。",
        supportCount: 1,
      },
      {
        id: "issue_5",
        title: "合意の正当性",
        summary: "少人数の熟議で得た結論を、地域全体の合意とみなせる条件。",
        supportCount: 1,
      },
    ],
    participants,
    reports: MOCK_REPORTS,
    synthesis: buildMockSynthesis(now.getTime()),
  });
}

const MOCK_REPORTS = [
  {
    questionId: "issue_1",
    question: "匿名性と責任のバランス",
    introduction:
      "参加者の多くは、本音を言える匿名性の価値を認めつつ、荒らしや無責任な発言への懸念も共有していました。両立の仕組みについて3つの方向性が見えています。",
    items: [
      {
        title: "段階的な実名化",
        description: "最初は匿名で発言し、提案として採用する段階で名前を出す二段階方式。",
      },
      {
        title: "AIによる発言の整理",
        description: "攻撃的な表現をAIが言い換え候補として提示し、本人が選んで投稿する。",
      },
      {
        title: "責任ある少人数グループ",
        description: "顔の見える5〜6人の班で議論し、班単位で意見を全体に届ける。",
      },
    ],
  },
  {
    questionId: "issue_2",
    question: "AIファシリテーターの公平性",
    introduction:
      "AIの要約や論点整理は便利だという声が多い一方、偏りを誰がどう検証するかが最大の論点になりました。",
    items: [
      {
        title: "プロンプトの公開",
        description: "AIに与えている指示や評価軸を住民が誰でも確認できるようにする。",
      },
      {
        title: "人間の監査役",
        description: "持ち回りの住民監査役がAIのまとめと元の発言を照合する。",
      },
    ],
  },
];

function round3(n) {
  return Math.round(n * 1000) / 1000;
}
