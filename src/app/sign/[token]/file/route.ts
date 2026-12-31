import { db, schema } from "@/db";
import { activeRequest, requestDocument, signingEnabled } from "@/lib/public-links";

export const dynamic = "force-dynamic";

/** Serve the original document bytes behind the signing token. */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  if (!signingEnabled()) return new Response("Not found", { status: 404 });

  const [row] = await db
    .select({ doc: schema.documents })
    .from(schema.signatureRequests)
    .innerJoin(schema.documents, requestDocument)
    .where(activeRequest(token))
    .limit(1);
  if (!row) return new Response("Not found", { status: 404 });

  const bytes = new Uint8Array(Buffer.from(row.doc.fileData, "base64"));
  const safeName = row.doc.fileName.replace(/[^\w.\- ]/g, "_");

  return new Response(bytes, {
    headers: {
      "Content-Type": row.doc.mimeType,
      "Content-Disposition": `inline; filename="${safeName}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
