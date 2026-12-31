import { redirect } from "next/navigation";

export default function ESignRedirect() {
  redirect("/closing?tab=esign");
}
