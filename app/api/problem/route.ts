import { NextResponse } from "next/server";
import { llmJson, readJson, fail, str, obj, arr, oneOf, UserError } from "@/lib/llm";
import { DIFFICULTIES, TOPICS, type Problem } from "@/lib/types";

const SYSTEM = `You are a FAANG interviewer writing ONE original coding interview problem.
Requirements:
- Solvable in JavaScript as a single pure function.
- Inputs and output must be plain JSON values (numbers, strings, booleans, arrays, objects).
  No linked-list/tree node classes: if the topic needs a graph or tree, pass it as arrays (edges or adjacency list).
- Output must be deterministic. If several answers are valid, define a canonical one (e.g. "return indices in ascending order").
- 8 tests including edge cases (empty input, single element, duplicates, negatives, large values where relevant).
  The first 2 tests must match the examples.
- referenceSolution: a correct, efficient JavaScript function with exactly that name and params.
- Keep the statement under 120 words.
- Each example "explanation" is ONE short sentence (max 20 words). Work things out silently; never show your reasoning, corrections or "wait/actually" in any field.
If the candidate's skills are given, you may theme the story around them, but the problem must still match the topic.

Return JSON:
{"title":"","statement":"","constraints":[""],
 "examples":[{"input":"nums = [2,7,11,15], target = 9","output":"[0,1]","explanation":""}],
 "functionName":"twoSum","params":["nums","target"],
 "tests":[{"args":[[2,7,11,15],9],"expected":[0,1]}],
 "referenceSolution":"function twoSum(nums, target) { ... }"}`;

// Models sometimes leak their scratch work into explanations ("Wait... actually let me reconsider").
// Show nothing rather than confusing self-talk; keep it to one short sentence.
function cleanExplanation(t: string): string {
  if (/\b(wait|actually|let me|reconsider|hmm|recheck|re-check|oops)\b/i.test(t)) return "";
  const first = t.split(/(?<=[.!?])\s/)[0] ?? "";
  return first.length > 180 ? "" : first;
}

const IDENT = /^[A-Za-z_$][\w$]{0,40}$/;

export async function POST(req: Request) {
  try {
    const body = await readJson(req);
    const difficulty = oneOf(body.difficulty, DIFFICULTIES, "medium");
    let topic = str(body.topic, 40);
    if (!(TOPICS as readonly string[]).includes(topic) || topic === "Random") {
      const real = TOPICS.filter((t) => t !== "Random");
      topic = real[Math.floor(Math.random() * real.length)];
    }
    const skills = str(body.skills, 400);
    const avoid = arr(body.avoid).map((t) => str(t, 80)).filter(Boolean).slice(0, 5);

    const out = obj(
      await llmJson(
        SYSTEM,
        `Difficulty: ${difficulty}\nTopic: ${topic}\nCandidate skills: ${skills || "(unknown)"}\n` +
          (avoid.length ? `The candidate ALREADY did: ${avoid.join(", ")}. Write a completely different problem (different idea, not a variant). Never write "Two Sum" variants if one was already done.\n` : "") +
          `Seed: ${Math.random().toString(36).slice(2, 8)}`,
        { tier: "accurate", timeoutMs: 60_000, accurateWaitMs: 30_000 }
      )
    );

    const functionName = str(out.functionName, 41);
    const params = arr(out.params).map((p) => str(p, 41));
    if (!IDENT.test(functionName) || !params.length || !params.every((p) => IDENT.test(p))) {
      throw new UserError("Couldn't prepare a valid problem. Please try again.", 502);
    }
    const tests = arr(out.tests)
      .map(obj)
      .filter((t) => Array.isArray(t.args) && t.args.length === params.length && "expected" in t)
      .slice(0, 12)
      .map((t) => ({ args: t.args as unknown[], expected: t.expected }));
    if (tests.length < 3) throw new UserError("Couldn't prepare a valid problem. Please try again.", 502);

    const problem: Problem = {
      title: str(out.title, 80) || "Coding problem",
      difficulty,
      topic,
      statement: str(out.statement, 1500),
      constraints: arr(out.constraints).map((c) => str(c, 160)).filter(Boolean).slice(0, 6),
      examples: arr(out.examples).map(obj).slice(0, 3).map((e) => ({
        input: str(e.input, 300), output: str(e.output, 300), explanation: cleanExplanation(str(e.explanation, 400)),
      })),
      functionName,
      params,
      starterCode: `function ${functionName}(${params.join(", ")}) {\n  // Write your solution here\n\n}\n`,
      tests,
      referenceSolution: str(out.referenceSolution, 6000),
    };
    return NextResponse.json(problem);
  } catch (e) {
    return fail(e);
  }
}
