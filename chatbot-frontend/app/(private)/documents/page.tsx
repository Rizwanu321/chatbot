import type { Metadata } from "next";

import { DEFAULT_PAGE_SIZE } from "@data";
import { getApiErrorMessage } from "@lib/api-error";
import { getRefreshToken } from "@lib/getRefreshToken";
import { buildAuthCookieHeader } from "@lib/getServerSession";
import { getToken } from "@lib/getToken";
import axios from "@config/axios";

import { DocumentsTable } from "./components";

export const metadata: Metadata = {
  title: "Documents",
};

const DocumentsPage = async () => {
  const initialData = await fetchDocuments();
  return <DocumentsTable initialData={initialData} />;
};

export default DocumentsPage;

// ─── Server-side data fetching ────────────────────────────────────────────────

const fetchDocuments = async (
  page = 0,
  size = DEFAULT_PAGE_SIZE,
): Promise<DocumentsResponse> => {
  const [token, refreshToken] = await Promise.all([getToken(), getRefreshToken()]);
  const cookieHeader = buildAuthCookieHeader(token, refreshToken);

  const params = new URLSearchParams({
    page: String(page),
    size: String(size),
  });

  try {
    const { data } = await axios.get<DocumentsResponse>(
      `/api/documents?${params.toString()}`,
      {
        headers: cookieHeader ? { cookie: cookieHeader } : undefined,
      },
    );
    return data;
  } catch (error: unknown) {
    console.error(getApiErrorMessage(error));
    return { documents: [], total: 0 };
  }
};
