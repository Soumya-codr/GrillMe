import { NextResponse } from "next/server";
import { extractText, getDocumentProxy } from "unpdf";
import { fail, rateLimit, UserError } from "@/lib/llm";

export async function POST(req: Request) {
  try {
    rateLimit(req);
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) throw new UserError("No PDF uploaded.");
    if (file.size > 5 * 1024 * 1024) throw new UserError("PDF too large (max 5MB).");

    let text = "";
    try {
      const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()));
      text = String((await extractText(pdf, { mergePages: true })).text).trim();
    } catch {
      throw new UserError("Couldn't read that PDF. Paste the text instead.");
    }
    // Image-only PDF (Canva, scans): tell the browser to OCR it locally.
    if (text.length < 50) return NextResponse.json({ code: "no_text" });
    return NextResponse.json({ text: text.slice(0, 12000) });
  } catch (e) {
    return fail(e);
  }
}
