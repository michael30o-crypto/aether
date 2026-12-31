import { requireSession } from "@/lib/session";
import { dataMode } from "@/lib/data-mode";
import { FeedbackProvider } from "@/components/Feedback";
import Workspace from "@/components/Workspace";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, org } = await requireSession();
  return (
    <FeedbackProvider>
      <Workspace name={user.name} organization={org.name}
        preview={dataMode() === "sample" ? "Sample data" : process.env.NODE_ENV === "development" ? "Local" : null}>
        {children}
      </Workspace>
    </FeedbackProvider>
  );
}
