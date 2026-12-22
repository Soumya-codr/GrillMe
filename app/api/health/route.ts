import { NextResponse } from "next/server";
import { healthReport } from "@/lib/llm";

// Live model latency/failure stats, useful while demoing or debugging slowness.
export async function GET() {
  return NextResponse.json({ models: healthReport(), at: new Date().toISOString() });
}
