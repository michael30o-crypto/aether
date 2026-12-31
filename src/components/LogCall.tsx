import { logCall } from "@/app/(app)/prospect/actions";
import { ActionForm } from "./Feedback";

export default function LogCall({ contactId, tail }: { contactId: string; tail: string | null }) {
  return (
    <ActionForm action={logCall} className="editor surface" reset>
      <input type="hidden" name="contactId" value={contactId} />
      <label>Call outcome
        <select name="outcome" defaultValue="" required>
          <option value="" disabled>Select outcome</option>
          <option value="connected">Connected</option>
          <option value="voicemail">Voicemail</option>
          <option value="no-answer">No answer</option>
          <option value="not-interested">Not interested</option>
        </select>
      </label>
      <label>Follow-up date (09:00 UTC)<input name="followUp" type="date" /></label>
      {tail && <label>Owner response for N{tail}
        <select name="sellerResponse" defaultValue="">
          <option value="">No new information</option>
          <option value="open">Owner is open to a sale</option>
          <option value="declined">Owner declined outreach</option>
        </select>
      </label>}
      <label className="full">Call notes<textarea name="note" maxLength={2000} rows={2} placeholder="What did you agree to?" /></label>
      <p className="hint full">Only record what the owner said. Not interested or declined outreach stops active playbooks.</p>
      <button className="primary-button">Save call</button>
    </ActionForm>
  );
}
