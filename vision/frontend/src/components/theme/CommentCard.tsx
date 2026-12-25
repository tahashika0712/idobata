import { MessageCircle } from "lucide-react";
import {
  type OpinionReaction,
  REACTION_LABELS,
} from "../../lib/tahashika/opinionReaction";

interface CommentCardProps {
  text: string;
  type: "problem" | "solution";
  emoji?: string;
  isMine?: boolean;
  disabled?: boolean;
  onReact: (reaction: OpinionReaction) => void;
}

/**
 * [tahashika] テーマのページの「寄せられた意見」のカード。
 * 見た目は、上流の意見一覧ページ（/comments）のカードをもとにしている。
 * ボタンを押すと、その意見について AI との対話が始まる。
 */
const CommentCard = ({
  text,
  type,
  emoji,
  isMine = false,
  disabled = false,
  onReact,
}: CommentCardProps) => {
  return (
    <div className="relative border border-neutral-200 rounded-lg p-3 bg-white hover:shadow-sm transition-all duration-200">
      {emoji && (
        <span
          aria-hidden="true"
          className="absolute top-2 right-3 text-5xl leading-none opacity-60 pointer-events-none select-none"
        >
          {emoji}
        </span>
      )}
      <div className="flex items-center gap-2 min-h-12">
        <span
          className={`px-2 py-1 text-sm rounded-md ${type === "problem" ? "bg-orange-100 text-orange-700" : "bg-green-100 text-green-700"}`}
        >
          {type === "problem" ? "課題" : "解決策"}
        </span>
        {isMine && (
          <span className="text-sm text-neutral-500">あなたの意見</span>
        )}
      </div>
      <p className="text-base text-neutral-700 mt-2">{text}</p>
      {!isMine && (
        <div className="flex flex-wrap gap-2 mt-3">
          {(Object.keys(REACTION_LABELS) as OpinionReaction[]).map(
            (reaction) => (
              <button
                key={reaction}
                type="button"
                disabled={disabled}
                onClick={() => onReact(reaction)}
                className="inline-flex items-center gap-1.5 rounded-full border border-blue-300 bg-white px-3 py-1.5 text-sm font-medium text-blue-600 transition-colors hover:bg-blue-50 disabled:opacity-50"
              >
                <MessageCircle className="h-4 w-4" aria-hidden="true" />
                {REACTION_LABELS[reaction]}
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
};

export default CommentCard;
