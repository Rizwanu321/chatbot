import type { Metadata } from "next";
import { redirect } from "next/navigation";

import getServerSession from "@lib/getServerSession";

import { ProfileSettings } from "./components";

export const metadata: Metadata = {
  title: "Profile",
};

const ProfilePage = async () => {
  const session = await getServerSession();
  if (!session) {
    redirect("/login");
  }

  return <ProfileSettings session={session} />;
};

export default ProfilePage;
