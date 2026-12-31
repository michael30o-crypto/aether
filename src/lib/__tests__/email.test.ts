import { describe, expect, it } from "vitest";
import { buildSignRequestEmail, escapeHtml } from "../email";

describe("escapeHtml", () => {
  it("escapes all dangerous characters", () => {
    expect(escapeHtml(`<script>alert("x") & 'y'</script>`)).toBe(
      "&lt;script&gt;alert(&quot;x&quot;) &amp; &#39;y&#39;&lt;/script&gt;",
    );
  });
});

describe("buildSignRequestEmail", () => {
  const base = {
    to: "jane@acmeair.com",
    signerName: "Jane Barrett",
    docTitle: "LOI — 2014 G550 N126HR",
    signUrl: "https://example.com/sign/abc123",
    orgName: "Onyejide Aviation",
    from: "deals@onyejide.example",
  };

  it("addresses the signer and links the signing URL", () => {
    const email = buildSignRequestEmail(base);
    expect(email.to).toEqual(["jane@acmeair.com"]);
    expect(email.from).toBe("deals@onyejide.example");
    expect(email.subject).toContain("LOI — 2014 G550 N126HR");
    expect(email.html).toContain('href="https://example.com/sign/abc123"');
    expect(email.html).toContain("Jane Barrett");
  });

  it("includes the broker message when present", () => {
    const email = buildSignRequestEmail({
      ...base,
      message: "Valid through the 30th.",
    });
    expect(email.html).toContain("Valid through the 30th.");
  });

  it("escapes HTML injection in every user-controlled field", () => {
    const email = buildSignRequestEmail({
      ...base,
      signerName: `<img src=x onerror=alert(1)>`,
      message: `<script>steal()</script>`,
    });
    expect(email.html).not.toContain("<img src=x");
    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("&lt;script&gt;");
  });
});
