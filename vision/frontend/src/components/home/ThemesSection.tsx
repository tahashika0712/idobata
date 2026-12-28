// [tahashika] トップページに議論テーマ一覧を表示するセクション（上流には無い追加）
import { Link } from "../../contexts/MockContext";
import { useTutorial } from "../tutorial/TutorialContext";
import ThemeCard from "./ThemeCard";

export interface ThemesSectionTheme {
  _id: string;
  title: string;
  description?: string;
  emoji?: string | null;
  keyQuestionCount?: number;
  commentCount?: number;
}

interface ThemesSectionProps {
  themes: ThemesSectionTheme[];
  maxItems?: number;
}

const ThemesSection = ({ themes, maxItems = 6 }: ThemesSectionProps) => {
  // はじめての人向けの体験の間だけ、練習用のテーマを先頭に出す
  const { step, info } = useTutorial();
  const practice = step === "intro" || step === "theme" ? info?.theme : null;
  if (themes.length === 0 && !practice) return null;
  const shown = themes.slice(0, maxItems);

  return (
    <section className="pt-8">
      <div className="px-8 md:px-16">
        <div className="flex items-center justify-start gap-4 mb-4">
          <img
            src="/images/home-themes.png"
            alt="議論テーマ"
            className="w-10 h-10"
          />
          <h2 className="text-2xl font-bold text-gray-900">議論テーマ</h2>
        </div>
        <p className="text-base text-neutral-600 mb-4">
          大きな話題ごとのまとまりです。関心のあるテーマを選んでください。
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {practice && (
            <div data-tutorial="theme">
              <ThemeCard
                id={practice._id}
                title={practice.title}
                description={practice.description}
                emoji={practice.emoji}
              />
            </div>
          )}
          {shown.map((theme) => (
            <ThemeCard
              key={theme._id}
              id={theme._id}
              title={theme.title}
              description={theme.description || ""}
              emoji={theme.emoji}
              keyQuestionCount={theme.keyQuestionCount || 0}
              commentCount={theme.commentCount || 0}
            />
          ))}
        </div>
        {themes.length > shown.length && (
          <div className="mt-4 text-right">
            <Link
              to="/themes"
              className="text-primary font-medium hover:underline"
            >
              すべてのテーマを見る（{themes.length}件）
            </Link>
          </div>
        )}
      </div>
    </section>
  );
};

export default ThemesSection;
