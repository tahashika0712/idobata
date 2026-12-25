export enum ApiErrorType {
  NETWORK_ERROR = "NETWORK_ERROR",
  TIMEOUT_ERROR = "TIMEOUT_ERROR",
  SERVER_ERROR = "SERVER_ERROR",
  NOT_FOUND = "NOT_FOUND",
  VALIDATION_ERROR = "VALIDATION_ERROR",
  UNAUTHORIZED = "UNAUTHORIZED",
  FORBIDDEN = "FORBIDDEN",
  RATE_LIMITED = "RATE_LIMITED",
  UNKNOWN_ERROR = "UNKNOWN_ERROR",
}

export class ApiError extends Error {
  public readonly type: ApiErrorType;
  public readonly statusCode?: number;
  public readonly originalError?: unknown;
  public readonly data?: unknown;

  constructor(
    type: ApiErrorType,
    message: string,
    options?: {
      statusCode?: number;
      originalError?: unknown;
      data?: unknown;
    }
  ) {
    super(message);
    this.name = "ApiError";
    this.type = type;
    this.statusCode = options?.statusCode;
    this.originalError = options?.originalError;
    this.data = options?.data;

    Object.setPrototypeOf(this, ApiError.prototype);
  }

  static fromHttpError(response: Response, data?: unknown): ApiError {
    const statusCode = response.status;
    let type: ApiErrorType;
    let message: string;

    switch (statusCode) {
      case 400:
        type = ApiErrorType.VALIDATION_ERROR;
        message = "Invalid request data";
        break;
      case 401:
        type = ApiErrorType.UNAUTHORIZED;
        message = "Authentication required";
        break;
      case 403:
        type = ApiErrorType.FORBIDDEN;
        message = "Access forbidden";
        break;
      case 404:
        type = ApiErrorType.NOT_FOUND;
        message = "Resource not found";
        break;
      case 429: {
        // 回数制限。サーバーが返す日本語のメッセージをそのまま利用者に見せる
        type = ApiErrorType.RATE_LIMITED;
        const serverMessage = (data as { error?: unknown } | undefined)?.error;
        message =
          typeof serverMessage === "string"
            ? serverMessage
            : "送信が多すぎます。少し待ってから送ってください。";
        break;
      }
      case 500:
      case 502:
      case 503:
      case 504:
        type = ApiErrorType.SERVER_ERROR;
        message = "Server error occurred";
        break;
      default:
        type = ApiErrorType.UNKNOWN_ERROR;
        message = `HTTP error! status: ${statusCode}`;
    }

    return new ApiError(type, message, { statusCode, data });
  }

  static fromNetworkError(error: Error): ApiError {
    return new ApiError(ApiErrorType.NETWORK_ERROR, "Network error occurred", {
      originalError: error,
    });
  }

  static fromTimeoutError(): ApiError {
    return new ApiError(ApiErrorType.TIMEOUT_ERROR, "Request timed out");
  }

  static fromUnknownError(error: unknown): ApiError {
    const message =
      error instanceof Error ? error.message : "Unknown error occurred";
    return new ApiError(ApiErrorType.UNKNOWN_ERROR, message, {
      originalError: error,
    });
  }
}

/**
 * 利用者に見せるエラーコード。意味と対処は管理画面の「エラー確認」に載せている。
 * サーバーが付けたコード（A・L・S1・C）を優先し、届かなかったときだけ画面側で決める。
 */
export const errorCodeOf = (error?: ApiError): string => {
  const code = (error?.data as { code?: unknown } | undefined)?.code;
  if (typeof code === "string") return code;
  if (error?.type === ApiErrorType.TIMEOUT_ERROR) return "N2";
  if (
    error?.type === ApiErrorType.NETWORK_ERROR ||
    error?.originalError instanceof TypeError // Safari は "Load failed" になる
  ) {
    return "N1";
  }
  return "S2"; // いどばたのサーバーからの応答ではない
};

/** チャットの送信に失敗したときに利用者に見せる文 */
export const chatSendErrorText = (error?: ApiError): string => {
  const code = errorCodeOf(error);
  let text =
    "メッセージを送れませんでした。少し待ってから、もう一度送ってください。";
  if (error?.type === ApiErrorType.RATE_LIMITED) {
    text = error.message; // 待つ時間が入っている
  } else if (code.startsWith("A")) {
    text =
      "AIからの返事を受け取れませんでした。少し待ってから、もう一度送ってください。";
  } else if (code === "N1") {
    text =
      "通信できませんでした。電波やWi-Fiを確認してから、もう一度送ってください。";
  } else if (code === "N2") {
    text =
      "返事に時間がかかりすぎたため、中断しました。もう一度送ってください。";
  }
  return `${text}（エラーコード：${code}）`;
};
