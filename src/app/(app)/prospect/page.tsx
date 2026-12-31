import WorkspaceTabs from "@/components/WorkspaceTabs";
import PageHeader from "@/components/PageHeader";
import { Plane } from "lucide-react";
import Link from "next/link";
import QueueView from "./QueueView";
import SignalsView from "./SignalsView";
import IntelView from "./IntelView";

export const dynamic = "force-dynamic";
export const metadata = { title: "Daily brief" };

export default async function ProspectingWorkspace({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const params = await searchParams;
  const tab =
    params.tab === "signals" ? "signals" : params.tab === "intel" ? "intel" : "queue";

  return (
    <div>
      <PageHeader
        title="Daily brief"
        description="Follow-ups first, then scheduled outreach and aircraft to review."
        actions={
          <Link href="/registry" className="primary-button">
            <Plane /> Find aircraft
          </Link>
        }
      />
      <WorkspaceTabs
        active={tab}
        tabs={[
          { key: "queue", label: "Queue", href: "/prospect" },
          { key: "signals", label: "Watchlist", href: "/prospect?tab=signals" },
          { key: "intel", label: "Market scan", href: "/prospect?tab=intel" },
        ]}
      />
      {tab === "queue" && <QueueView task={params.task} />}
      {tab === "signals" && <SignalsView />}
      {tab === "intel" && <IntelView searchParams={searchParams} />}
    </div>
  );
}
