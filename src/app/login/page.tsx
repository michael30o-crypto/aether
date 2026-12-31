import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { signupMode } from "@/lib/auth";
import AuthFrame from "@/components/AuthFrame";
import LoginForm from "./LoginForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  if (await getSession()) redirect("/");
  return <AuthFrame allowSignup={signupMode() !== "closed"}><LoginForm /></AuthFrame>;
}
