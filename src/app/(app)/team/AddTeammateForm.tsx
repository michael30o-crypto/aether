import { ActionForm } from "@/components/Feedback";
import { addTeammate } from "./actions";

export default function AddTeammateForm({ owner }: { owner: boolean }) {
  return (
    <ActionForm action={addTeammate} className="editor surface" reset>
      <label>Name<input name="name" required maxLength={120} autoComplete="off" /></label>
      <label>Work email<input type="email" name="email" required autoComplete="off" /></label>
      <label>Initial password<input
        type="password"
        name="password"
        required
        minLength={12}
        maxLength={256}
        autoComplete="new-password"
        placeholder="12 or more characters"
      /></label>
      <label>Role<select name="role">
        <option value="member">Member</option>
        {owner && <option value="admin">Admin</option>}
      </select></label>
      <p className="hint full">This creates access immediately. No email is sent. Share the initial password privately and ask the member to change it in Team.</p>
      <button type="submit" className="primary-button">Add member</button>
    </ActionForm>
  );
}
