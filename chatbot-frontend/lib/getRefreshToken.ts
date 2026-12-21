"use server";

import { cookies } from "next/headers";

import { COOKIE_NAMES } from "@data";

export const getRefreshToken = async (): Promise<string | undefined> => {
  return (await cookies()).get(COOKIE_NAMES.REFRESH)?.value;
};
