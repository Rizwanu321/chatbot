"use server";

import { cookies } from "next/headers";

import { COOKIE_NAMES } from "@data";

export async function getToken(): Promise<string | undefined> {
  return (await cookies()).get(COOKIE_NAMES.ACCESS)?.value;
}
