import type { Metadata } from "next";
import LoginClient from "./LoginClient";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to your Dreamer server to manage your deployments and projects.",
};

export default function LoginPage() {
  return <LoginClient />;
}
