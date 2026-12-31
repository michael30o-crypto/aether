import { redirect } from "next/navigation";

export default function CompsRedirect() {
  redirect("/market?tab=comps");
}
