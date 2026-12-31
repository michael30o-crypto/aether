import WorkspaceTabs from "@/components/WorkspaceTabs";
import DocCheckView from "./DocCheckView";
import ESignView from "./ESignView";
import PageHeader from "@/components/PageHeader";

export const dynamic = "force-dynamic";
export const metadata = { title: "Deal rooms" };

export default async function ClosingWorkspace({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const params = await searchParams;
  const tab = params.tab === "esign" ? "esign" : "docs";

  return (
    <div>
      <PageHeader
        title="Deal rooms"
        description="Compare a spec sheet with records, or prepare a document for one signer."
      />
      <WorkspaceTabs
        active={tab}
        tabs={[
          { key: "docs", label: "Document check", href: "/closing" },
          { key: "esign", label: "Signatures", href: "/closing?tab=esign" },
        ]}
      />
      {tab === "docs" ? <DocCheckView /> : <ESignView deal={params.deal} />}
    </div>
  );
}
