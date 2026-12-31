// Outbound email via the Resend REST API — no SDK dependency.
// Requires RESEND_API_KEY, EMAIL_FROM and APP_URL.
// Builders are pure so they can be unit-tested.

export function emailEnabled() {
  return Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM && process.env.APP_URL);
}

export function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export type EmailPayload = {
  from: string;
  to: string[];
  subject: string;
  html: string;
};

export function buildSignRequestEmail(opts: {
  to: string;
  signerName: string;
  docTitle: string;
  signUrl: string;
  message?: string | null;
  orgName: string;
  from?: string;
}): EmailPayload {
  const org = escapeHtml(opts.orgName);
  const title = escapeHtml(opts.docTitle);
  const name = escapeHtml(opts.signerName);
  const url = escapeHtml(opts.signUrl);

  return {
    from: opts.from ?? process.env.EMAIL_FROM ?? "onboarding@resend.dev",
    to: [opts.to],
    subject: `Test signature request: ${opts.docTitle}`,
    html: [
      `<div style="font-family:system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px">`,
      `<div style="font-family:monospace;font-weight:bold;letter-spacing:3px">&#9650; ${org.toUpperCase()}</div>`,
      `<h2 style="margin-top:24px">Hi ${name},</h2>`,
      `<p>${org} invited you to test signing <strong>${title}</strong>.</p>`,
      opts.message
        ? `<blockquote style="border-left:3px solid #888;margin:16px 0;padding:4px 12px;color:#444">${escapeHtml(opts.message)}</blockquote>`
        : "",
      `<p><a href="${url}" style="display:inline-block;background:#1a56db;color:#fff;padding:10px 20px;border-radius:6px;text-decoration:none">Review &amp; sign</a></p>`,
      `<p style="color:#555;font-size:13px">Test documents only. This link expires seven days after creation. Do not forward it.</p>`,
      `<p style="color:#aaa;font-size:11px;margin-top:32px">Sent by ${org} · Powered by AETHER</p>`,
      `</div>`,
    ].join(""),
  };
}

/** Send through Resend. Returns an error string, or null on success. */
export async function sendEmail(payload: EmailPayload): Promise<string | null> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return "Email is not configured (set RESEND_API_KEY).";

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    signal: AbortSignal.timeout(12_000),
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  }).catch((error: unknown) => {
    if (!(error instanceof TypeError || error instanceof DOMException)) throw error;
    console.error("[email] provider unavailable", error.name);
    return null;
  });
  if (!res) return "Could not confirm delivery. Check the mail provider before retrying.";
  if (!res.ok) {
    return `Email was not accepted (${res.status}). Check the sender configuration.`;
  }
  return null;
}
