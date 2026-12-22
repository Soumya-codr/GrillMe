import { NextResponse } from "next/server";
import { llmJson, readJson, fail, str, obj, arr, UserError } from "@/lib/llm";
import type { ResumeDoc } from "@/lib/types";

const SYSTEM = `You convert plain resume text into structured JSON for a PDF template.
COPY TEXT VERBATIM. Do not rewrite, shorten, fix, or add any words. Only split it into fields.
Remove bullet symbols (•, -, *) from the start of bullets.

Section kinds:
- "text": a paragraph (e.g. summary). Use "text".
- "entries": education, experience, projects, open source. Each entry:
  title (e.g. project name or degree + school), right (dates/CGPA/location shown on the right, or ""),
  subtitle (role/org line if separate, or ""), tech (tech-stack line if present, or ""), bullets.
- "skills": lines like "Label: a, b, c". Each as {label, items}.
- "list": simple lines (achievements, certifications) as items.

contact: phone, email, links, city, each as one item. url: the link if the item is a URL or email ("mailto:..."), else "".

Return JSON:
{"name":"","contact":[{"text":"","url":""}],
 "sections":[{"title":"","kind":"text|entries|skills|list","text":"",
   "entries":[{"title":"","right":"","subtitle":"","tech":"","bullets":[""]}],
   "skills":[{"label":"","items":""}],"items":[""]}]}`;

const KINDS = ["text", "entries", "skills", "list"] as const;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

export async function POST(req: Request) {
  try {
    const body = await readJson(req);
    const resume = str(body.resume, 12000);
    if (resume.length < 50) throw new UserError("Resume text is too short.");

    const out = obj(await llmJson(SYSTEM, resume, { tier: "accurate", timeoutMs: 60_000 }));
    const doc: ResumeDoc = {
      name: str(out.name, 80),
      contact: arr(out.contact).map(obj).map((c) => ({ text: str(c.text, 120), url: str(c.url, 200) })).filter((c) => c.text).slice(0, 8),
      sections: arr(out.sections).map(obj).slice(0, 12).map((s) => ({
        title: str(s.title, 60),
        kind: KINDS.find((k) => k === s.kind) ?? "list",
        text: str(s.text, 2000),
        entries: arr(s.entries).map(obj).slice(0, 12).map((e) => ({
          title: str(e.title, 200), right: str(e.right, 80), subtitle: str(e.subtitle, 200), tech: str(e.tech, 300),
          bullets: arr(e.bullets).map((b) => str(b, 600)).filter(Boolean).slice(0, 8),
        })),
        skills: arr(s.skills).map(obj).map((k) => ({ label: str(k.label, 60), items: str(k.items, 400) })).filter((k) => k.label || k.items).slice(0, 10),
        items: arr(s.items).map((i) => str(i, 400)).filter(Boolean).slice(0, 12),
      })).filter((s) => s.title),
    };

    // Verify the model didn't rewrite anything: every rendered piece of text must exist in the source.
    const src = norm(resume);
    const pieces = [
      doc.name,
      ...doc.sections.flatMap((s) => [s.text, ...s.items, ...s.skills.map((k) => k.items), ...s.entries.flatMap((e) => [e.title, ...e.bullets])]),
    ].filter((t) => t && t.length > 8);
    const found = pieces.filter((t) => src.includes(norm(t))).length;
    const fidelity = pieces.length ? found / pieces.length : 0;
    if (!doc.name || !doc.sections.length || fidelity < 0.85) {
      return NextResponse.json({ error: "Couldn't format this resume reliably.", fidelity }, { status: 422 });
    }
    return NextResponse.json({ ...doc, fidelity });
  } catch (e) {
    return fail(e);
  }
}
