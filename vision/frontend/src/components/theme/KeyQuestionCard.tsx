import { CheckCircle, Megaphone, MessageSquareWarning } from "lucide-react";
import { Card, CardContent, CardTitle } from "../../components/ui/card";
import { Link } from "../../contexts/MockContext";

interface KeyQuestionCardProps {
  question: string;
  tagLine?: string;
  emoji?: string;
  tags?: string[];
  voteCount: number;
  issueCount: number;
  solutionCount: number;
  themeId: string;
  qid: string;
}

const KeyQuestionCard = ({
  question,
  tagLine,
  emoji,
  tags,
  voteCount,
  issueCount,
  solutionCount,
  themeId,
  qid,
}: KeyQuestionCardProps) => {
  // [tahashika] 題名の先頭に、文字として入れる
  const titleEmoji = emoji ? `${emoji} ` : "";

  return (
    <Link to={`/themes/${themeId}/questions/${qid}`} className="block">
      <Card className="hover:shadow-md transition-all duration-200 hover:border-primary-700">
        <CardContent className="p-4">
          {tagLine ? (
            <>
              <CardTitle className="font-semibold text-lg mb-2">
                {titleEmoji}
                {tagLine}
              </CardTitle>
              <p className="text-base text-muted-foreground mb-3">{question}</p>
            </>
          ) : (
            <CardTitle className="font-semibold text-lg mb-3">
              {titleEmoji}
              {question}
            </CardTitle>
          )}

          <div className="flex flex-wrap gap-3 text-base text-muted-foreground">
            {tags && tags.length > 0 && (
              <div className="flex flex-wrap gap-1 mb-2 w-full">
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className="border border-gray-300 rounded-full px-2 py-0.5 text-sm text-gray-600"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}
            {/* [tahashika] 論点ページの一番下のボタン（AttentionBox）で押された数 */}
            {voteCount > 0 && (
              <span className="flex items-center font-semibold text-primary">
                <Megaphone className="h-4 w-4 mr-1" />
                注目: {voteCount}人
              </span>
            )}
            <span className="flex items-center">
              <MessageSquareWarning className="h-4 w-4 mr-1 text-primary" />
              課題: {issueCount}
            </span>
            <span className="flex items-center">
              <CheckCircle className="h-4 w-4 mr-1 text-primary" />
              解決策: {solutionCount}
            </span>
          </div>
        </CardContent>
      </Card>
    </Link>
  );
};

export default KeyQuestionCard;
