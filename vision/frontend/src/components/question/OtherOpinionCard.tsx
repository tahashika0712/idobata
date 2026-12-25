import { MessageCircle } from "lucide-react";

interface OtherOpinionCardProps {
  text: string;
  label: string;
  type: "課題" | "解決策";
}

const OtherOpinionCard = ({ text, label, type }: OtherOpinionCardProps) => {
  const getTagStyles = () => {
    if (type === "課題") {
      return "bg-red-100 border border-red-200 text-red-500";
    }
    return "bg-green-100 border border-green-300 text-green-500";
  };

  return (
    <div className="bg-white border border-black/16 rounded-2xl p-5 flex flex-col gap-2.5 relative w-full md:w-[calc(50%-8px)]">
      <div className="absolute -top-3 left-0">
        <div
          className={`${getTagStyles()} rounded-full px-3 py-0 flex items-center justify-center gap-1`}
        >
          <span className="text-xs font-normal leading-8 tracking-wide">
            {type}
          </span>
        </div>
      </div>
      <p className="text-base font-normal text-gray-800 leading-8 tracking-wide">
        {text}
      </p>
      <div className="flex items-center gap-2">
        <div className="w-8 h-8 border border-black/36 bg-blue-50 text-blue-400 rounded-full flex items-center justify-center">
          <MessageCircle className="w-5 h-5 stroke-2" aria-hidden="true" />
        </div>
        <span className="text-base font-bold text-gray-800 leading-8 tracking-wide">
          {label}
        </span>
      </div>
    </div>
  );
};

export default OtherOpinionCard;
