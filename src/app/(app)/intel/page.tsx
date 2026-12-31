import { redirect } from "next/navigation";

export default function IntelRedirect() {
  redirect("/prospect?tab=intel");
}
