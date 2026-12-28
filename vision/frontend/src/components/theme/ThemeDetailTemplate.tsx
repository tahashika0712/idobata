import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import type { OpinionOrigin } from "../../lib/tahashika/opinionReaction"; // [tahashika]
import { apiClient } from "../../services/api/apiClient";
import { chatSendErrorText } from "../../services/api/apiError"; // [tahashika]
import { MessageType } from "../../types";
import { userIdManager } from "../../utils/userIdManager";
import { FloatingChat, type FloatingChatRef } from "../chat";
import BreadcrumbView from "../common/BreadcrumbView";
import SectionHeading from "../common/SectionHeading";
import CommentCard from "./CommentCard";
import KeyQuestionCard from "./KeyQuestionCard";
import ThemeCard from "./ThemeCard";

interface ThemeDetailTemplateProps {
  theme: {
    _id: string;
    title: string;
    description: string;
  };
  keyQuestions: {
    id: number | string;
    question: string;
    tagLine?: string;
    emoji?: string;
    tags?: string[];
    voteCount: number;
    issueCount: number;
    solutionCount: number;
  }[];
  issues: {
    id: number | string;
    text: string;
    emoji?: string;
    isMine?: boolean;
  }[];
  solutions: {
    id: number | string;
    text: string;
    emoji?: string;
    isMine?: boolean;
  }[];
  disabled?: boolean;
  onSendMessage?: (message: string) => void;
  // [tahashika] 意見への反応。text は起点の意見の文
  onReact?: (origin: OpinionOrigin, text: string) => void;
  isReacting?: boolean;
}

const ThemeDetailTemplate = forwardRef<
  FloatingChatRef,
  ThemeDetailTemplateProps
>(
  (
    {
      theme,
      keyQuestions,
      issues,
      solutions,
      disabled = false,
      onSendMessage,
      onReact,
      isReacting = false,
    },
    ref
  ) => {
    const [activeTab, setActiveTab] = useState<"issues" | "solutions">(
      "issues"
    );
    const chatRef = useRef<FloatingChatRef>(null);
    const [threadId, setThreadId] = useState<string | null>(null);
    const [userId, setUserId] = useState<string>(() =>
      userIdManager.getUserId()
    );

    useImperativeHandle(ref, () => ({
      addMessage: (content: string, type: MessageType) => {
        chatRef.current?.addMessage(content, type);
      },
      startStreamingMessage: (content: string, type: MessageType) => {
        return chatRef.current?.startStreamingMessage(content, type) || "";
      },
      updateStreamingMessage: (id: string, content: string) => {
        chatRef.current?.updateStreamingMessage(id, content);
      },
      endStreamingMessage: (id: string) => {
        chatRef.current?.endStreamingMessage(id);
      },
      clearMessages: () => {
        chatRef.current?.clearMessages();
      },
      open: () => chatRef.current?.open(), // [tahashika]
    }));

    const handleSendMessageInternal = async (message: string) => {
      console.log("Message sent:", message);

      if (onSendMessage) {
        onSendMessage(message);
        return;
      }

      chatRef.current?.addMessage(message, "user");

      const result = await apiClient.sendMessage(
        userId,
        message,
        theme._id,
        threadId || undefined
      );

      if (result.isErr()) {
        console.error("Failed to send message:", result.error);
        chatRef.current?.addMessage(
          chatSendErrorText(result.error), // [tahashika] エラーコード付き
          "system"
        );
        return;
      }

      const responseData = result.value;

      chatRef.current?.addMessage(responseData.response, "system");

      if (responseData.threadId) {
        setThreadId(responseData.threadId);
      }

      if (responseData.userId && responseData.userId !== userId) {
        setUserId(responseData.userId);
        userIdManager.setUserId(responseData.userId);
      }
    };

    const breadcrumbItems = [
      { label: "テーマ一覧", href: "/themes" },
      { label: theme.title, href: `/themes/${theme._id}` },
    ];

    useEffect(() => {
      if (!userIdManager.getUserId()) {
        userIdManager.setUserId(userId);
      }
    }, [userId]);

    return (
      <div className="container mx-auto px-6 py-8">
        <div>
          <BreadcrumbView items={breadcrumbItems} />
        </div>

        {/* 上部のテキストセクション */}
        <div className="mb-8 space-y-2">
          <h2 className="text-2xl-bold text-zinc-800">
            この内容についてAIと対話しましょう
          </h2>
          <p className="text-md text-zinc-800">
            対話内容はAIによって自動要約され論点ごとのレポートにまとめられます。
          </p>
        </div>

        {/* テーマのカード */}
        <div className="mb-8">
          <ThemeCard title={theme.title} description={theme.description} />
        </div>

        <div className="mb-8">
          <SectionHeading title={`論点（${keyQuestions.length}件）`} />
          <p className="text-sm text-gray-600 mb-4">
            寄せられた意見をもとに、このテーマの中で話し合いたいことを分けたものです。
          </p>
          <div className="space-y-4" data-tutorial="question">
            {keyQuestions.map((question) => (
              <KeyQuestionCard
                key={question.id}
                question={question.question}
                tagLine={question.tagLine}
                emoji={question.emoji}
                tags={question.tags}
                voteCount={question.voteCount}
                issueCount={question.issueCount}
                solutionCount={question.solutionCount}
                themeId={theme._id}
                qid={question.id.toString()}
              />
            ))}
          </div>
        </div>

        <div className="mb-12">
          <SectionHeading title="寄せられた意見" />
          <p className="text-sm text-gray-600 mb-4">
            気になる意見のボタンを押すと、その意見についてAIと話せます。
          </p>

          <div className="flex border-b border-border mb-4">
            <button
              className={`flex-1 py-2 px-4 text-base font-bold ${
                activeTab === "issues"
                  ? "border-b-4 border-primary-700 text-primary"
                  : "text-neutral-700"
              }`}
              onClick={() => setActiveTab("issues")}
              type="button"
            >
              課題 ({issues.length})
            </button>
            <button
              className={`flex-1 py-2 px-4 text-base font-bold ${
                activeTab === "solutions"
                  ? "border-b-4 border-primary-700 text-primary"
                  : "text-neutral-700"
              }`}
              onClick={() => setActiveTab("solutions")}
              type="button"
            >
              解決策 ({solutions.length})
            </button>
          </div>

          <div className="space-y-3">
            {activeTab === "issues"
              ? issues.map((issue) => (
                  <CommentCard
                    key={issue.id}
                    text={issue.text}
                    type="problem"
                    emoji={issue.emoji}
                    isMine={issue.isMine}
                    disabled={disabled || isReacting}
                    onReact={(reaction) =>
                      onReact?.(
                        { type: "problem", id: String(issue.id), reaction },
                        issue.text
                      )
                    }
                  />
                ))
              : solutions.map((solution) => (
                  <CommentCard
                    key={solution.id}
                    text={solution.text}
                    type="solution"
                    emoji={solution.emoji}
                    isMine={solution.isMine}
                    disabled={disabled || isReacting}
                    onReact={(reaction) =>
                      onReact?.(
                        { type: "solution", id: String(solution.id), reaction },
                        solution.text
                      )
                    }
                  />
                ))}
          </div>
        </div>

        <FloatingChat
          ref={chatRef}
          onSendMessage={handleSendMessageInternal}
          disabled={disabled}
        />
      </div>
    );
  }
);

export default ThemeDetailTemplate;
