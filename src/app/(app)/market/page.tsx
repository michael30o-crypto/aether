import WorkspaceTabs from "@/components/WorkspaceTabs";
import PageHeader from "@/components/PageHeader";
import ListingsView from "./ListingsView";
import CompsView from "./CompsView";
import TransfersView from "./TransfersView";
import { dataMode } from "@/lib/data-mode";

export const dynamic = "force-dynamic";
export const metadata = { title: "Market" };

export default async function MarketWorkspace({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const params = await searchParams;
  const reports = dataMode() !== "sample";
  const tab = params.tab === "comps" ? "comps" : reports && params.tab === "transfers" ? "transfers" : "listings";

  return (
    <div>
      <PageHeader
        title="Market"
        description="Manage listings and compare recorded asking and sale prices."
      />
      <WorkspaceTabs
        active={tab}
        tabs={[
          { key: "listings", label: "My listings", href: "/market" },
          { key: "comps", label: "Comparables", href: "/market?tab=comps" },
          ...(reports ? [{ key: "transfers", label: "Transfers", href: "/market?tab=transfers" }] : []),
        ]}
      />
      {tab === "listings" ? <ListingsView /> : tab === "transfers" ? <TransfersView params={params} /> : <CompsView type={params.type} />}
    </div>
  );
}
