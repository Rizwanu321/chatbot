import type { Metadata } from "next";

import { DEFAULT_PAGE_SIZE } from "@data";
import { getApiErrorMessage } from "@lib/api-error";
import { getRefreshToken } from "@lib/getRefreshToken";
import { buildAuthCookieHeader } from "@lib/getServerSession";
import { getToken } from "@lib/getToken";
import axios from "@config/axios";

import { FeedbackTable } from "./components";

export const metadata: Metadata = {
  title: "Feedback",
};

const FeedbackPage = async () => {
  const initialData = await fetchFeedback();
  return <FeedbackTable initialData={initialData} />;
};

export default FeedbackPage;

// ─── Server-side data fetching ────────────────────────────────────────────────

const fetchFeedback = async (
  page = 0,
  size = DEFAULT_PAGE_SIZE,
): Promise<FeedbackResponse> => {
  const [token, refreshToken] = await Promise.all([getToken(), getRefreshToken()]);
  const cookieHeader = buildAuthCookieHeader(token, refreshToken);

  const params = new URLSearchParams({
    page: String(page),
    size: String(size),
  });

  try {
    const { data } = await axios.get<FeedbackResponse>(
      `/api/feedback?${params.toString()}`,
      {
        headers: cookieHeader ? { cookie: cookieHeader } : undefined,
      },
    );
    return data;
  } catch (error: unknown) {
    console.error(getApiErrorMessage(error));
    return {
      feedback: [],
      total: 0,
      summary: {
        total: 0,
        positive: 0,
        neutral: 0,
        negative: 0,
        satisfaction_rate: null,
      },
    };
  }
};
