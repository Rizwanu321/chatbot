import { isAxiosError } from "axios";

export const getApiErrorMessage = (error: unknown, fallback = "Something went wrong"): string => {
  if (isAxiosError<ErrorData>(error)) {
    const data = error.response?.data;
    if (typeof data?.message === "string" && data.message.trim()) {
      return data.message;
    }
    if (typeof data?.detail === "string" && data.detail.trim()) {
      return data.detail;
    }
    if (Array.isArray(data?.detail) && data.detail[0]?.msg) {
      return data.detail[0].msg;
    }
    return error.message || fallback;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return fallback;
};
