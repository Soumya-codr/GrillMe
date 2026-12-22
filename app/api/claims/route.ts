import { NextResponse } from "next/server";
import { llmJson, readJson, fail, str, obj, arr, oneOf, UserError } from "@/lib/llm";
import { CATEGORIES, type Claim } from "@/lib/types";

const SYSTEM = `You are a sharp technical interviewer preparing to grill a candidate on their resume.
Extract the 4 most interview-worthy, TESTABLE claims for the target role.
Prefer specific projects and technical skills the candidate says they used.
If a job description is given, prefer claims that matter for that job.
If "focus lines" are given, those were just added or reworded to fit the job: ALWAYS include them first.
Skip vague fluff (hardworking, team player, passionate).
Rewrite each claim as a short first-person statement close to the resume wording (max 20 words).
If the text is not a resume, return {"claims":[]}.
Return JSON: {"claims":[{"text":"...","category":"skill|project|achievement|role"}]}`;

export async function POST(req: Request) {
  try {
    const body = await readJson(req);
    const resume = str(body.resume, 12000);
    const role = str(body.role, 100) || "Software Engineer Intern";
    const jd = str(body.jd, 4000);
    const focus = arr(body.focus).map((f) => str(f, 400)).filter(Boolean).slice(0, 4);
    if (resume.length < 50) throw new UserError("Resume text is too short. Paste at least a few lines.");

    const out = obj(
      await llmJson(
        SYSTEM,
        `Target role: ${role}\n` +
          (jd ? `Job description:\n"""\n${jd}\n"""\n` : "") +
          (focus.length ? `Focus lines:\n${focus.map((f) => `- ${f}`).join("\n")}\n` : "") +
          (str(body.repoSummary, 1500) ? `Their GitHub repo (prefer claims you can check against it): ${str(body.repoSummary, 1500)}\n` : "") +
          `\nResume:\n"""\n${resume}\n"""`,
        { tier: "accurate", timeoutMs: 40_000 }
      )
    );
    const claims: Claim[] = arr(out.claims)
      .map(obj)
      .map((c) => ({ text: str(c.text, 200), category: oneOf(c.category, CATEGORIES, "skill") }))
      .filter((c) => c.text)
      .slice(0, 4)
      .map((c, i) => ({ ...c, id: `c${i + 1}` }));

    if (!claims.length) throw new UserError("I couldn't find testable claims. Add your projects and skills.", 422);
    return NextResponse.json({ claims });
  } catch (e) {
    return fail(e);
  }
}
