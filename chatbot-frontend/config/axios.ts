import axios, { type InternalAxiosRequestConfig } from "axios";

const isServer = typeof window === "undefined";

const axiosInstance = axios.create({
  baseURL: isServer ? process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000" : "",
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
});

export const s3Axios = axios.create();

let refreshPromise: Promise<void> | null = null;

type RetryableConfig = InternalAxiosRequestConfig & {
  _retry?: boolean;
};

if (!isServer) {
  axiosInstance.interceptors.response.use(
    (response) => response,
    async (error: unknown) => {
      if (!axios.isAxiosError(error) || !error.config) {
        return Promise.reject(error);
      }

      const originalRequest = error.config as RetryableConfig;
      const status = error.response?.status;
      const url = originalRequest.url ?? "";

      const isAuthEndpoint =
        url.includes("/api/auth/login") ||
        url.includes("/api/auth/register") ||
        url.includes("/api/auth/refresh");

      if (status === 401 && !originalRequest._retry && !isAuthEndpoint) {
        originalRequest._retry = true;
        try {
          if (!refreshPromise) {
            refreshPromise = axiosInstance
              .post("/api/auth/refresh")
              .then(() => undefined)
              .finally(() => {
                refreshPromise = null;
              });
          }
          await refreshPromise;
          return axiosInstance(originalRequest);
        } catch (refreshError) {
          if (
            typeof window !== "undefined" &&
            !window.location.pathname.startsWith("/login") &&
            !window.location.pathname.startsWith("/register")
          ) {
            window.location.replace("/login");
          }
          return Promise.reject(refreshError);
        }
      }

      return Promise.reject(error);
    },
  );
}

export default axiosInstance;
