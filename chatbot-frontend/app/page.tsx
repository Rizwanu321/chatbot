import { redirect } from "next/navigation";

import getServerSession from "@lib/getServerSession";

export default async function HomePage() {
  const session = await getServerSession();
  if (session) {
    redirect("/chat");
  }
  redirect("/login");
}
