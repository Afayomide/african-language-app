import { NextResponse } from "next/server";
import { beTutorRoutes } from "@/lib/apiRoutes";

export async function PUT(req: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  // Forward the body: it says whether the original or the cleaned recording is accepted.
  const body = await req.text();
  const response = await fetch(beTutorRoutes.acceptVoiceAudioSubmission(id), {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      authorization: req.headers.get("authorization") || ""
    },
    body: body || "{}"
  });
  const data = await response.json();
  return NextResponse.json(data, { status: response.status });
}
