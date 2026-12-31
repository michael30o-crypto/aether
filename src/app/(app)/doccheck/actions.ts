"use server";

import { verifyDocument, type DocReport } from "@/lib/doccheck";
import { requireSession } from "@/lib/session";
import { takeSlot } from "@/lib/limits";

export type AnalyzeState = { report: DocReport | null; fileName: string | null };

const MAX_BYTES = 15 * 1024 * 1024; // 15 MB

export async function analyzeDocument(
  _prev: AnalyzeState,
  formData: FormData,
): Promise<AnalyzeState> {
  const { org, user } = await requireSession();
  if (!(await takeSlot("verify", user.id, 15, 60))) {
    return { fileName: null, report: { ok: false, error: "Please wait a minute before checking another file.", findings: [], otherTails: [], chars: 0 } };
  }
  const pasted = String(formData.get("pasted") ?? "").trim();
  const file = formData.get("file");

  let text = pasted;
  let fileName: string | null = null;

  if (!text && file instanceof File && file.size > 0) {
    fileName = file.name;
    if (file.size > MAX_BYTES)
      return {
        fileName,
        report: {
          ok: false,
          error: "File is over 15 MB. Export a smaller PDF or paste the text instead.",
          findings: [],
          otherTails: [],
          chars: 0,
        },
      };

    const buf = new Uint8Array(await file.arrayBuffer());
    if (file.name.toLowerCase().endsWith(".pdf") || file.type === "application/pdf") {
      try {
        const { extractText, getDocumentProxy } = await import("unpdf");
        const pdf = await getDocumentProxy(buf);
        const out = await extractText(pdf, { mergePages: true });
        text = out.text;
      } catch {
        return {
          fileName,
          report: {
            ok: false,
            error:
              "Could not read this PDF. If it is a scanned image, there is no text layer to extract — paste the details manually instead.",
            findings: [],
            otherTails: [],
            chars: 0,
          },
        };
      }
    } else {
      text = new TextDecoder("utf-8", { fatal: false }).decode(buf);
    }
  }

  if (!text)
    return {
      fileName,
      report: {
        ok: false,
        error: "Upload a PDF/text file or paste the document text.",
        findings: [],
        otherTails: [],
        chars: 0,
      },
    };

  if (text.length > 250_000)
    return { fileName, report: { ok: false, error: "Check a shorter excerpt (up to 250,000 characters).", findings: [], otherTails: [], chars: text.length } };
  return { fileName, report: await verifyDocument(text, org.id) };
}
