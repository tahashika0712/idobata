// [tahashika] 意見の共通点と違い・意見まとめを、AI が作った元のデータの形（JSON）で保存する。
// DB の管理用の値（_id など）は使い道が無いので入れない。

interface ReportMeta {
  version?: number;
  createdAt?: string;
}
interface DebateData extends ReportMeta {
  axes?: {
    title: string;
    options?: { label: string; description: string }[];
  }[];
  agreementPoints?: string[];
  disagreementPoints?: string[];
}
interface ReportExample extends ReportMeta {
  introduction: string;
  issues: { title: string; description: string }[];
}

export const debateToJson = (d: DebateData) => ({
  version: d.version,
  createdAt: d.createdAt,
  axes: (d.axes ?? []).map(({ title, options }) => ({
    title,
    options: (options ?? []).map(({ label, description }) => ({
      label,
      description,
    })),
  })),
  agreementPoints: d.agreementPoints ?? [],
  disagreementPoints: d.disagreementPoints ?? [],
});

export const opinionToJson = (r: ReportExample) => ({
  version: r.version,
  createdAt: r.createdAt,
  introduction: r.introduction,
  issues: r.issues.map(({ title, description }) => ({ title, description })),
});
