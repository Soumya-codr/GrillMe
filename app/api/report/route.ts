import { NextResponse } from "next/server";
import { llmJson, readJson, fail, str, obj, arr, UserError } from "@/lib/llm";
import type { Report } from "@/lib/types";

const SYSTEM = `You write the final GrillMe interview report for a student.
Skip claims marked "skipped" (not tested): give them no items.
For every TESTED claim give 2-3 concrete studyTopics (each max 8 words) the candidate should learn to defend it,
and honestRewrite: a truthful version of the resume line based on what they actually showed
(for legit claims, a sharper version using specifics they mentioned).
Also: title, a fun 2-4 word rank ("Certified Mid-LARPer", "Actually Cooked", "Built Different"),
and summary: 2 sentences, honest and encouraging.
Return JSON: {"title":"","summary":"","items":[{"claimId":"c1","studyTopics":[""],"honestRewrite":""}]}`;

const POINTS = { legit: 100, unclear: 50, larp: 0 } as const;

export async function POST(req: Request) {
  try {
    const body = await readJson(req);
    const role = str(body.role, 100);
    const claims = arr(body.claims).map(obj).map((c) => ({ id: str(c.id, 10), text: str(c.text, 200) })).filter((c) => c.id && c.text).slice(0, 4);
    if (!claims.length) throw new UserError("Nothing to report yet.");
    const verdicts = arr(body.verdicts).map(obj);
    const statusOf = (id: string) => {
      const s = str(verdicts.find((v) => v.claimId === id)?.status, 10);
      return s === "legit" || s === "larp" || s === "unclear" ? s : null;
    };

    // Score is computed in code so it's consistent and explainable, not an LLM guess.
    const judged = claims.map((c) => statusOf(c.id)).filter((s): s is keyof typeof POINTS => s !== null);
    if (!judged.length) throw new UserError("Answer at least one claim to get a report.");
    const score = Math.round(judged.reduce((sum, s) => sum + POINTS[s], 0) / judged.length);

    const lines = claims.map((c) => {
      const v = verdicts.find((x) => x.claimId === c.id) ?? {};
      return `[${c.id}] "${c.text}" -> ${statusOf(c.id) ?? "skipped"}. Reason: ${str(v.reason, 300)}. Evidence: ${str(v.evidence, 300)}`;
    });
    const out = obj(await llmJson(SYSTEM, `Target role: ${role}\nScore: ${score}/100\n\n${lines.join("\n")}`, { tier: "accurate", timeoutMs: 45_000 }));

    const items = claims.map((c) => {
      // Never judge or rewrite a line the candidate wasn't asked about.
      if (!statusOf(c.id)) return { claimId: c.id, studyTopics: [], honestRewrite: "" };
      const it = obj(arr(out.items).map(obj).find((x) => x.claimId === c.id));
      return {
        claimId: c.id,
        studyTopics: arr(it.studyTopics).map((t) => str(t, 140)).filter(Boolean).slice(0, 3),
        honestRewrite: str(it.honestRewrite, 250),
      };
    });

    const report: Report = {
      score,
      title: str(out.title, 40) || (score >= 70 ? "Built Different" : score >= 40 ? "Mid-LARPer" : "Certified LARPer"),
      summary: str(out.summary, 400),
      items,
    };
    return NextResponse.json(report);
  } catch (e) {
    return fail(e);
  }
}
