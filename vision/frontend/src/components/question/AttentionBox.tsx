import { Megaphone } from "lucide-react";
import { useLike } from "../../hooks/useLike";

interface AttentionBoxProps {
  questionId: string;
}

/**
 * [tahashika] レポートの一番下に置く「注目」ボタン。
 * 内容を読んだうえで、この論点を他の人にも知らせたいと思った人に押してもらう。
 * 記録は、上流で「気になる」と呼んでいるもの（Like の question）をそのまま使う。
 */
const AttentionBox = ({ questionId }: AttentionBoxProps) => {
  const { isLiked, likeCount, isLoading, error, toggleLike } = useLike(
    "question",
    questionId
  );

  return (
    <section className="flex flex-col items-center gap-4 text-center border-t border-gray-200 pt-8 mt-8">
      <div>
        <h3 className="text-xl md:text-2xl font-bold text-gray-800">
          <span className="inline-block">「注目」を押して、</span>
          <span className="inline-block">より多くの人と議論しよう！</span>
        </h3>
        <p className="text-sm md:text-base text-gray-600 mt-2">
          <span className="inline-block">
            大事だと思った論点を、ほかの人にも知らせられます。
          </span>
          <span className="inline-block">賛成・反対の投票ではありません。</span>
        </p>
      </div>
      <button
        type="button"
        onClick={toggleLike}
        disabled={isLoading}
        aria-pressed={isLiked}
        className={`flex items-center gap-3 rounded-full border-2 border-blue-500 px-8 py-4 text-lg md:text-xl font-bold transition-colors ${
          isLiked
            ? "bg-blue-500 text-white hover:bg-blue-600"
            : "bg-white text-blue-500 hover:bg-blue-50"
        }`}
      >
        <Megaphone
          className="w-6 h-6"
          fill={isLiked ? "currentColor" : "none"}
        />
        注目
        <span
          className={`border-l pl-3 ${isLiked ? "border-white/50" : "border-blue-200"}`}
        >
          {likeCount}人
        </span>
      </button>
      <p className="text-sm text-gray-500 min-h-5" aria-live="polite">
        {error ? (
          <span className="text-red-600">
            うまくいきませんでした。ページを読み直して、もう一度お試しください。
          </span>
        ) : (
          isLiked && "ありがとうございます。もう一度押すと取り消せます。"
        )}
      </p>
    </section>
  );
};

export default AttentionBox;
