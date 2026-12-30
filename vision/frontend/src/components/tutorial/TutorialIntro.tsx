// [tahashika] チュートリアルの最初に見せる、いどばたの説明（上流には無い追加）
// これだけを読んだ人にも、何のためのもので、どういう作りかが分かるようにする。
import type { ReactNode } from "react";

const Picture = ({ src, alt }: { src: string; alt: string }) => (
  <img
    src={src}
    alt={alt}
    width={1200}
    height={675}
    className="mb-3 max-h-[26vh] w-full rounded-xl bg-[#EAF3FE] object-contain"
  />
);

const PAINS = [
  ["声の大きい人の意見ばかり残る", "一人ずつ、自分のペースで AI と話せる"],
  ["意見が多すぎて、読みきれない", "AI が短い文に整理する"],
  ["集めたあと、次につながらない", "話し合うべき論点と、レポートにする"],
];

const Why = () => (
  <ul className="space-y-2">
    {PAINS.map(([pain, answer]) => (
      <li key={pain} className="rounded-lg bg-gray-50 px-3 py-2">
        <span className="block text-xs text-gray-600">😣 {pain}</span>
        <span className="block font-bold text-blue-700">→ {answer}</span>
      </li>
    ))}
  </ul>
);

const Label = ({
  children,
  className,
}: { children: ReactNode; className: string }) => (
  <span
    className={`mr-2 inline-block flex-shrink-0 rounded px-2 text-xs font-bold leading-5 ${className}`}
  >
    {children}
  </span>
);

const QUESTIONS = [
  {
    text: "🏥 通院や買い物の足をどう守る？",
    opinions: [
      ["課題", "バスが1日3本で、病院に行くのに半日かかる"],
      ["解決策", "近所の人の車に相乗りできるようにする"],
    ],
  },
  {
    text: "🌙 夜でも安心して帰るには？",
    opinions: [["課題", "駅からの道が暗くてこわい"]],
  },
];

const Structure = () => (
  <div className="rounded-xl border-2 border-blue-500 bg-blue-50 p-2.5">
    <p className="font-bold text-gray-900">
      <Label className="bg-blue-600 text-white">テーマ</Label>🚌
      町の移動を考える
    </p>
    <p className="text-xs text-gray-600">話し合いたい、大きな話題</p>
    {QUESTIONS.map(({ text, opinions }, i) => (
      <div
        key={text}
        className="mt-2 rounded-lg border border-teal-500 bg-white p-2"
      >
        <p className="font-bold text-gray-900">
          <Label className="bg-teal-700 text-white">論点</Label>
          {text}
        </p>
        {i === 0 && (
          <p className="text-xs text-gray-600">
            テーマの中で、答えを探したい問い
          </p>
        )}
        <ul className="mt-1 space-y-1">
          {opinions.map(([type, opinion]) => (
            <li
              key={opinion}
              className="flex items-start rounded bg-gray-50 px-2 py-1 text-xs leading-5"
            >
              <Label
                className={
                  type === "課題"
                    ? "bg-red-100 text-red-800"
                    : "bg-green-100 text-green-800"
                }
              >
                {type}
              </Label>
              {opinion}
            </li>
          ))}
        </ul>
      </div>
    ))}
  </div>
);

const FLOW = [
  ["💬", "あなたが AI と話す", "会員登録はいりません"],
  ["✨", "AI が意見を取り出す", "「課題」と「解決策」の短い文にします"],
  ["🧩", "近い論点に集まる", "ほかの人の意見と並びます"],
  ["📊", "レポートやイラストになる", "みんなで次の一手を考える材料になります"],
];

const ROLES = [
  ["参加する人", "話す・読む"],
  ["AI", "聞く・整理する"],
  ["運営する人", "テーマを決める"],
];

const Flow = () => (
  <ol>
    {FLOW.map(([icon, title, note], i) => (
      <li key={title}>
        {i > 0 && (
          <span
            aria-hidden="true"
            className="ml-[17px] block h-3 w-0.5 bg-blue-300"
          />
        )}
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-blue-100 text-lg"
          >
            {icon}
          </span>
          <span>
            <span className="block font-bold text-gray-900">{title}</span>
            <span className="block text-xs text-gray-600">{note}</span>
          </span>
        </div>
      </li>
    ))}
  </ol>
);

const PAGES: { title: string; content: ReactNode }[] = [
  {
    title: "いどばたは、みんなの声を集めて、話し合いにつなげる場所です",
    content: (
      <>
        <Picture
          src="/images/tutorial-what.webp"
          alt="井戸のまわりに集まった人たちが、思い思いに話している様子"
        />
        <p>
          井戸端会議のように、思ったことを AI に話すだけ。AI
          が意見として整理し、みんなの声と合わせて見えるようにします。
        </p>
        <p className="mt-2 rounded-lg bg-blue-50 px-3 py-2 text-xs leading-relaxed">
          自治体、会社、学校、地域の集まりなどが、大勢の意見を聞いて、次の一手を考えるために使います。
        </p>
      </>
    ),
  },
  {
    title: "こんな困りごとを減らすためのものです",
    content: (
      <>
        <Picture
          src="/images/tutorial-why.webp"
          alt="一人だけが大きな声で話し、まとめる人は紙の山に埋もれ、ほかの人は黙っている会議の様子"
        />
        <Why />
      </>
    ),
  },
  {
    title: "「テーマ ＞ 論点 ＞ 意見」で整理します",
    content: (
      <>
        <Structure />
        <p className="mt-2 text-xs text-gray-600">
          論点は、集まった意見をもとに AI が作ります。
        </p>
      </>
    ),
  },
  {
    title: "話したことは、こうして形になります",
    content: (
      <>
        <Flow />
        <dl className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
          {ROLES.map(([who, what]) => (
            <div key={who} className="rounded-lg bg-blue-50 px-1 py-2">
              <dt className="font-bold text-blue-700">{who}</dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
      </>
    ),
  },
];
export const INTRO_PAGES = PAGES.length;

/** 高さがページごとに変わらないように、全部を重ねて置き、1 枚だけを見せる */
export const TutorialIntro = ({ page }: { page: number }) => (
  <div className="grid">
    {PAGES.map(({ title, content }, i) => (
      <div
        key={title}
        className={`col-start-1 row-start-1 min-w-0 ${
          i === page ? "animate-in fade-in-0 duration-500" : "invisible"
        }`}
      >
        <strong className="mb-2 block text-base leading-snug text-gray-900">
          {title}
        </strong>
        {content}
      </div>
    ))}
  </div>
);

export const IntroDots = ({ page }: { page: number }) => (
  <span className="mr-auto flex gap-1.5">
    <span className="sr-only">
      {INTRO_PAGES}枚中{page + 1}枚目
    </span>
    {PAGES.map(({ title }, i) => (
      <span
        key={title}
        aria-hidden="true"
        className={`h-2 w-2 rounded-full ${i === page ? "bg-blue-500" : "bg-gray-300"}`}
      />
    ))}
  </span>
);
