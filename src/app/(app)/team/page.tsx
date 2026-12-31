import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/session";
import Collapse from "@/components/Collapse";
import PageHeader from "@/components/PageHeader";
import { ActionForm } from "@/components/Feedback";
import AddTeammateForm from "./AddTeammateForm";
import { changePassword, removeTeammate } from "./actions";

export const dynamic = "force-dynamic";

export default async function TeamPage() {
  const session = await requireSession();
  const canManage = ["owner", "admin"].includes(session.user.role);

  const members = await db
    .select({
      id: schema.users.id, name: schema.users.name, role: schema.users.role,
      email: schema.users.email, createdAt: schema.users.createdAt,
    })
    .from(schema.users)
    .where(eq(schema.users.organizationId, session.org.id))
    .orderBy(asc(schema.users.createdAt));

  return (
    <div>
      <PageHeader
        eyebrow={session.org.name}
        title="Team"
        description={`${members.length} ${members.length === 1 ? "member" : "members"} with workspace access.`}
      />

      <div className="toolbar">
        {canManage && (
          <Collapse label="Add member">
            <AddTeammateForm owner={session.user.role === "owner"} />
          </Collapse>
        )}
        <Collapse label="Change my password" tone="hint">
          <ActionForm action={changePassword} className="editor surface" reset>
            <label>Current password<input required type="password" name="current" autoComplete="current-password" /></label>
            <label>New password<input required type="password" name="password" minLength={12} maxLength={256} autoComplete="new-password" placeholder="12 or more characters" /></label>
            <button className="primary-button">Change password</button>
          </ActionForm>
        </Collapse>
      </div>

      <div className="team-table-wrap surface data-scroll">
        <table className="team-table records" aria-label="Team roster">
          <thead>
            <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-mut">
              {["Name", "Email", "Role", "Joined", ""].map((h, i) => (
                <th key={i} className="px-4 py-3 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.id} className="border-b border-line/50">
                <td className="px-4 py-3">
                  <div className="team-member">
                    <span className="avatar">
                      {m.name.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase()}
                    </span>
                    <span>
                      {m.name}
                      {m.id === session.user.id && <small>You</small>}
                    </span>
                  </div>
                </td>
                <td data-label="Email" className="px-4 py-3 text-mut">{m.email}</td>
                <td data-label="Role" className="px-4 py-3">
                  <span className="rounded bg-panel2 px-2 py-0.5 text-xs uppercase text-mut">
                    {m.role}
                  </span>
                </td>
                <td data-label="Joined" className="px-4 py-3 text-mut">
                  {m.createdAt.toISOString().slice(0, 10)}
                </td>
                <td className="px-4 py-3 text-right">
                  {canManage && m.id !== session.user.id && m.role !== "owner" &&
                    (session.user.role === "owner" || m.role === "member") && (
                    <ActionForm action={removeTeammate} confirm={`Remove ${m.name} from the workspace? They will be signed out.`}>
                      <input type="hidden" name="id" value={m.id} />
                      <button className="danger" aria-label={`Remove ${m.name}`}>Remove</button>
                    </ActionForm>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
