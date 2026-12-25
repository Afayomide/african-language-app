import { NextResponse } from "next/server";
import { beTutorRoutes } from "@/lib/apiRoutes";

/** Delete one copy of content recorded more than once. */
export async function DELETE(req: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const response = await fetch(beTutorRoutes.voiceAudioSubmission(id), {
    method: "DELETE",
    headers: { authorization: req.headers.get("authorization") || "" }
  });
  const data = await response.json();
  return NextResponse.json(data, { status: response.status });
}
