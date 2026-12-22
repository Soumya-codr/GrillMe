export const CATEGORIES = ["skill", "project", "achievement", "role"] as const;
export const STATUSES = ["legit", "larp", "unclear"] as const;

/** One opening question + this many follow-ups per claim. */
export const MAX_FOLLOWUPS = 3;

export type Claim = { id: string; text: string; category: (typeof CATEGORIES)[number] };

export type Turn = { claimId: string; question: string; answer: string };

export type Verdict = {
  claimId: string;
  status: (typeof STATUSES)[number];
  reason: string;
  evidence: string; // the user's own words
  roast: string;
  confidence?: "high" | "low";
  appealed?: boolean; // the candidate disagreed and the verdict was re-reviewed
  appealNote?: string; // what the re-review decided, shown under the line
  repoFacts?: { tech: string; found: boolean; where: string }[]; // checked in their GitHub code
};

export type Report = {
  score: number;
  title: string;
  summary: string;
  items: { claimId: string; studyTopics: string[]; honestRewrite: string }[];
};

// ---------------- JD tailoring ----------------

export type Tailoring = {
  title: string;
  company: string;
  keywords: { name: string; status: "present" | "hidden" | "missing" }[];
  edits: { id: string; original: string; rewritten: string; why: string; keywords: string[]; stretch: boolean; unbacked: string[] }[];
  advice: string;
  scoreBefore: number;
  scoreAfter: number;
};

/** Structured resume used to render the PDF template. */
export type ResumeDoc = {
  name: string;
  contact: { text: string; url: string }[];
  sections: {
    title: string;
    kind: "text" | "entries" | "skills" | "list";
    text: string;
    entries: { title: string; right: string; subtitle: string; tech: string; bullets: string[] }[];
    skills: { label: string; items: string }[];
    items: string[];
  }[];
};

/** A saved, tailored resume version (kept in the browser only). */
export type ResumeVersion = { id: string; name: string; text: string; jd: string; score: number; createdAt: number };

// ---------------- Meeting room / coding round ----------------

export const MODES = ["viva", "coding", "full"] as const;
export type Mode = (typeof MODES)[number];

export const DIFFICULTIES = ["easy", "medium", "hard"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export const ROUND_MINUTES: Record<Difficulty, number> = { easy: 15, medium: 20, hard: 30 };

export const TOPICS = [
  "Random", "Arrays & Hashing", "Two Pointers", "Sliding Window", "Stack", "Binary Search",
  "Strings", "Intervals", "Greedy", "Heap / Priority Queue", "Graphs", "Dynamic Programming", "Backtracking",
] as const;

export type TestCase = { args: unknown[]; expected: unknown };

export type Problem = {
  title: string;
  difficulty: Difficulty;
  topic: string;
  statement: string;
  constraints: string[];
  examples: { input: string; output: string; explanation: string }[];
  functionName: string;
  params: string[];
  starterCode: string;
  tests: TestCase[];
  referenceSolution: string;
};

export type Line = { who: "ai" | "you"; text: string; round: "viva" | "coding" };

export const CODE_PHASES = ["understand", "approach", "code", "complexity", "edgecases", "wrap"] as const;
export type CodePhase = (typeof CODE_PHASES)[number];

export type RunSummary = { passed: number; total: number; error?: string };

export const CODE_AREAS = [
  "Understanding the problem",
  "Approach: brute force to optimal",
  "Complexity analysis",
  "Edge cases & testing",
  "Code quality",
  "Thinking out loud",
] as const;

export type CodeReview = {
  score: number; // 0-100, computed in code
  areas: { name: string; rating: number; note: string }[]; // rating 1-5
  code: { correctness: string; edgeCases: string; efficiency: string; readability: string };
  strengths: string[];
  improvements: string[];
};
