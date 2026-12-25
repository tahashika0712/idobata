import React, { useState, useEffect } from "react";
import type { ChangeEvent, FC, FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { apiClient } from "../../services/api/apiClient";
import { ApiErrorType } from "../../services/api/apiError";
import type {
  CreateThemePayload,
  Theme,
  UpdateThemePayload,
} from "../../services/api/types";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import ThemeQuestions from "./ThemeQuestions"; // [tahashika]

interface ThemeFormProps {
  theme?: Theme;
  isEdit?: boolean;
}

const ThemeForm: FC<ThemeFormProps> = ({ theme, isEdit = false }) => {
  const navigate = useNavigate();
  const [formData, setFormData] = useState<
    CreateThemePayload | UpdateThemePayload
  >({
    title: "",
    description: "",
    slug: "",
    isActive: true,
    customPrompt: "",
    disableNewComment: false,
    emoji: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isEdit && theme) {
      setFormData({
        title: theme.title,
        description: theme.description || "",
        slug: theme.slug,
        isActive: theme.isActive,
        customPrompt: theme.customPrompt || "",
        disableNewComment: theme.disableNewComment || false,
        emoji: theme.emoji || "",
      });
    }
    // [tahashika] theme 全体ではなく ID で初期化（テスト欄からのプロンプト取り込みで他の欄の入力を消さない）
  }, [isEdit, theme?._id]);

  // [tahashika] テスト欄から「本体に取り込む」で保存されたプロンプトをフォームにも反映する
  useEffect(() => {
    if (isEdit && theme) {
      setFormData((f) => ({ ...f, customPrompt: theme.customPrompt || "" }));
    }
  }, [theme?.customPrompt]);

  const handleChange = (
    e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    const { name, value, type } = e.target;

    setFormData((prev) => ({
      ...prev,
      [name]:
        type === "checkbox" ? (e.target as HTMLInputElement).checked : value,
    }));

    if (errors[name]) {
      setErrors((prev) => ({ ...prev, [name]: "" }));
    }
  };

  const validate = (): boolean => {
    const newErrors: Record<string, string> = {};

    if (!formData.title) {
      newErrors.title = "タイトルは必須です";
    }

    if (!formData.slug) {
      newErrors.slug = "スラッグは必須です";
    } else if (!/^[a-z0-9-]+$/.test(formData.slug as string)) {
      newErrors.slug = "スラッグは小文字、数字、ハイフンのみ使用できます";
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();

    if (!validate()) {
      return;
    }

    setIsSubmitting(true);

    if (isEdit && theme) {
      const result = await apiClient.updateTheme(theme._id, formData);

      result.match(
        () => {
          navigate("/themes");
        },
        (error) => {
          console.error("Form submission error:", error);

          if (error.type === ApiErrorType.VALIDATION_ERROR) {
            setErrors({ form: error.message });
          } else {
            alert(`エラーが発生しました: ${error.message}`);
          }
        }
      );
    } else {
      const result = await apiClient.createTheme(
        formData as CreateThemePayload
      );

      result.match(
        () => {
          navigate("/themes");
        },
        (error) => {
          console.error("Form submission error:", error);

          if (error.type === ApiErrorType.VALIDATION_ERROR) {
            setErrors({ form: error.message });
          } else {
            alert(`エラーが発生しました: ${error.message}`);
          }
        }
      );
    }

    setIsSubmitting(false);
  };

  return (
    <form onSubmit={handleSubmit} className="max-w-8xl">
      {errors.form && (
        <div className="bg-destructive/20 text-destructive-foreground p-4 rounded mb-4">
          {errors.form}
        </div>
      )}

      <div className="mb-4">
        <label
          htmlFor="title"
          className="block text-foreground font-medium mb-2"
        >
          タイトル
          <span className="text-destructive ml-1">*</span>
        </label>
        <Input
          id="title"
          name="title"
          value={formData.title as string}
          onChange={handleChange}
          className={errors.title ? "border-destructive" : ""}
        />
        {errors.title && (
          <p className="text-destructive text-sm mt-1">{errors.title}</p>
        )}
      </div>

      <div className="mb-4">
        <label
          htmlFor="description"
          className="block text-foreground font-medium mb-2"
        >
          説明
        </label>
        <textarea
          id="description"
          name="description"
          value={formData.description}
          onChange={handleChange}
          className="w-full px-3 py-2 border border-input rounded focus:outline-none focus:ring-2 focus:ring-ring"
          rows={4}
        />
      </div>

      <div className="mb-4">
        <label
          htmlFor="slug"
          className="block text-foreground font-medium mb-2"
        >
          スラッグ
          <span className="text-destructive ml-1">*</span>
        </label>
        <Input
          id="slug"
          name="slug"
          value={formData.slug as string}
          onChange={handleChange}
          className={errors.slug ? "border-destructive" : ""}
          placeholder="例: my-theme-slug"
        />
        {errors.slug && (
          <p className="text-destructive text-sm mt-1">{errors.slug}</p>
        )}
      </div>

      {/* [tahashika] テーマのカードに添える絵文字 */}
      <div className="mb-4">
        <label
          htmlFor="emoji"
          className="block text-foreground font-medium mb-2"
        >
          絵文字
          <span className="text-muted-foreground ml-1 text-sm">(省略可)</span>
        </label>
        <Input
          id="emoji"
          name="emoji"
          value={formData.emoji || ""}
          onChange={handleChange}
          className="w-24 text-center text-xl"
          placeholder="🌱"
        />
        <p className="text-muted-foreground text-sm mt-1">
          トップページなどのテーマのカードに表示します。1つだけ入力できます。
        </p>
      </div>

      <div className="mb-4 flex items-center">
        <input
          type="checkbox"
          id="isActive"
          name="isActive"
          checked={formData.isActive as boolean}
          onChange={handleChange}
          className="mr-2"
        />
        <label htmlFor="isActive" className="text-foreground">
          アクティブ
        </label>
      </div>

      <div className="mb-4">
        <label
          htmlFor="customPrompt"
          className="block text-foreground font-medium mb-2"
        >
          AI プロンプト
          <span className="text-muted-foreground ml-1 text-sm">(省略可)</span>
        </label>
        <textarea
          id="customPrompt"
          name="customPrompt"
          value={(formData.customPrompt as string) || ""}
          onChange={handleChange}
          className="w-full px-3 py-2 border border-input rounded focus:outline-none focus:ring-2 focus:ring-ring"
          rows={8}
        />
      </div>

      <div className="mb-4 flex items-center">
        <input
          type="checkbox"
          id="disableNewComment"
          name="disableNewComment"
          checked={formData.disableNewComment as boolean}
          onChange={handleChange}
          className="mr-2"
        />
        <label htmlFor="disableNewComment" className="text-foreground">
          新規コメントを無効化
        </label>
      </div>

      <div className="flex space-x-4">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "送信中..." : isEdit ? "更新" : "作成"}
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => navigate("/themes")}
        >
          キャンセル
        </Button>
      </div>

      {/* [tahashika] 重要論点は別の部品に分けた */}
      {isEdit && theme?._id && <ThemeQuestions themeId={theme._id} />}
    </form>
  );
};

export default ThemeForm;
