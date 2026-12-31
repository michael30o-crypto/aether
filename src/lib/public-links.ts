import { randomBytes } from "node:crypto";
import { and, eq, gt, ne } from "drizzle-orm";
import { schema } from "@/db";

export const SHARE_DAYS = 30;
export const SIGN_DAYS = 7;
export const consentVersion = "electronic-consent-v1";
export const makeLinkToken = () => randomBytes(32).toString("base64url");
export const signingEnabled = () => process.env.NODE_ENV !== "production" || process.env.AETHER_TEST_SIGNING === "1";
export const cutoff = (days: number) => new Date(Date.now() - days * 86_400_000);
export const expiresOn = (date: Date, days: number) => new Date(date.getTime() + days * 86_400_000);

export function activeShare(token: string) {
  const s = schema.shareLinks;
  return and(eq(s.token, token), eq(s.revoked, 0), gt(s.createdAt, cutoff(SHARE_DAYS)));
}

export function activeRequest(token: string) {
  const s = schema.signatureRequests;
  return and(eq(s.token, token), ne(s.status, "revoked"), gt(s.createdAt, cutoff(SIGN_DAYS)));
}

export const requestDocument = and(
  eq(schema.documents.id, schema.signatureRequests.documentId),
  eq(schema.documents.organizationId, schema.signatureRequests.organizationId),
);
