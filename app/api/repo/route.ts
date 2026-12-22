import { NextResponse } from "next/server";
import { fail, readJson, str, UserError } from "@/lib/llm";
import { githubLinks, readRepo } from "@/lib/repo";

// Reads a public GitHub repo for the interview. If no link is given, looks for one in the resume.
export async function POST(req: Request) {
  try {
    const body = await readJson(req);
    const resume = str(body.resume, 12000);
    const link = str(body.url, 300) || githubLinks(resume).sort((a, b) => b.split("/").length - a.split("/").length)[0] || "";
    if (!link) throw new UserError("No GitHub link found. Paste one to check your code too.", 404);
    const ctx = await readRepo(link, resume);
    return NextResponse.json(ctx);
  } catch (e) {
    return fail(e);
  }
}
