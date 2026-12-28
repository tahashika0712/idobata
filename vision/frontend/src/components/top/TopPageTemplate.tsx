import HeroSection from "../../components/home/HeroSection";
import type { Opinion } from "../../types";
import BreadcrumbView from "../common/BreadcrumbView";
import FeaturedQuestionsSection from "../home/FeaturedQuestionsSection";
import OpinionsSection from "../home/OpinionsSection";
import QuestionsTable from "../home/QuestionsTable";
import ThemesSection, { type ThemesSectionTheme } from "../home/ThemesSection"; // [tahashika]

export interface TopPageTemplateProps {
  latestQuestions?: {
    _id: string;
    questionText: string;
    tagLine?: string;
    emoji?: string; // [tahashika]
    tags?: string[];
    themeId?: string;
    issueCount?: number;
    solutionCount?: number;
    likeCount?: number;
    uniqueParticipantCount?: number;
    createdAt?: string;
  }[];
  latestOpinions?: Opinion[];
  latestThemes?: ThemesSectionTheme[]; // [tahashika]
}

const TopPageTemplate = ({
  latestQuestions = [],
  latestOpinions = [],
  latestThemes = [], // [tahashika]
}: TopPageTemplateProps) => {
  const maxFeaturedQuestions = 70;
  const featuredQuestions = latestQuestions
    .map((q) => ({
      id: q._id,
      title: q.questionText,
      description: q.tagLine || `${q.questionText.substring(0, 100)}...`,
      participantCount: q.uniqueParticipantCount || 0,
      commentCount: (q.issueCount || 0) + (q.solutionCount || 0),
      likeCount: q.likeCount || 0,
      themeId: q.themeId,
      tags: q.tags || [],
      emoji: q.emoji,
    }))
    .sort(
      (a, b) =>
        (b.participantCount || 0) +
        (b.commentCount || 0) +
        (b.likeCount || 0) -
        (a.participantCount || 0) -
        (a.commentCount || 0) -
        (a.likeCount || 0)
    )
    .slice(0, maxFeaturedQuestions);

  return (
    <div className="min-h-screen bg-white" data-tutorial-ready>
      <div className="container mx-auto px-4 pt-2">
        <BreadcrumbView items={[]} />
      </div>

      <HeroSection latestQuestions={latestQuestions} />

      {/* [tahashika] 議論テーマ一覧 */}
      <ThemesSection themes={latestThemes} />

      <OpinionsSection opinions={latestOpinions} />

      <FeaturedQuestionsSection questions={featuredQuestions} />

      <QuestionsTable
        questions={latestQuestions.map((q) => ({
          id: q._id,
          category: q.tagLine || "未分類",
          title: q.questionText,
          questionText: q.questionText,
          postCount: (q.issueCount || 0) + (q.solutionCount || 0),
          lastUpdated: q.createdAt || new Date().toISOString(),
          themeId: q.themeId,
          tagLine: q.tagLine,
          emoji: q.emoji,
          description: q.tagLine || `${q.questionText.substring(0, 100)}...`,
          participantCount: q.uniqueParticipantCount || 0,
          commentCount: (q.issueCount || 0) + (q.solutionCount || 0),
        }))}
      />
    </div>
  );
};

export default TopPageTemplate;
