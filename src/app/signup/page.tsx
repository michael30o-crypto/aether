import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { signupMode } from "@/lib/auth";
import AuthFrame from "@/components/AuthFrame";
import SignupForm from "./SignupForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Create a workspace" };

export default async function SignupPage() {
  if (await getSession()) redirect("/");
  const mode = signupMode();
  if (mode === "closed") redirect("/login");
  return <AuthFrame signup><SignupForm invite={mode === "invite"} /></AuthFrame>;
}
