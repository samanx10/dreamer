import type { Metadata } from "next";
import SetupClient from "./SetupClient";

export const metadata: Metadata = {
  title: "Set up Dreamer",
  description: "Create the admin account for this Dreamer server.",
};

export default function SetupPage() {
  return <SetupClient />;
}
