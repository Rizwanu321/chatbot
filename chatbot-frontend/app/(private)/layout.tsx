import { redirect } from "next/navigation";

import { AppShell } from "@components/common/app-shell";
import getServerSession from "@lib/getServerSession";

export default async function PrivateLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const session = await getServerSession();
  if (!session) {
    redirect("/login");
  }

  return <AppShell session={session}>{children}</AppShell>;
}
