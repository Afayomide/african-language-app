import test from "node:test";
import assert from "node:assert/strict";
import { VoiceArtistAudioUseCases } from "../application/use-cases/voice/audio/VoiceArtistAudioUseCases.js";
import type { ContentAudio } from "../domain/entities/Content.js";

const accepted: ContentAudio = {
  provider: "manual_upload", model: "", voice: "", locale: "", format: "mp3", url: "a.mp3", s3Key: "a.mp3",
  referenceType: "human_reference", workflowStatus: "accepted", reviewStatus: "accepted"
};
const empty: ContentAudio = {
  provider: "", model: "", voice: "", locale: "", format: "", url: "", s3Key: "",
  referenceType: "none", workflowStatus: "requested", reviewStatus: "unreviewed"
};

function queueFor(audioById: Record<string, ContentAudio>) {
  const ids = Object.keys(audioById);
  const reads = {
    listCurriculum: async () => ({
      lessons: [], units: [], chapters: [],
      items: ids.map((id) => ({ contentType: "sentence", contentId: id, lessonId: "l1" }))
    }),
    findContentSummaries: async () =>
      new Map(ids.map((id) => [`sentence:${id}`, { _id: id, audio: audioById[id] }])),
    listSubmissionSummaries: async () => []
  };
  const profiles = { findByUserId: async () => ({ id: "p1", isActive: true, language: "yoruba" }) };
  const useCases = new VoiceArtistAudioUseCases(reads as any, {} as any, {} as any, {} as any, profiles as any, {} as any);
  return useCases.listQueueContent("u1").then((result) => result!.queue.map((item) => item.content._id).sort());
}

test("the queue skips accepted audio unless a re-record was requested", async () => {
  const queue = await queueFor({
    done: accepted,
    redo: { ...accepted, reRecordRequested: true },
    open: empty
  });
  assert.deepEqual(queue, ["open", "redo"]);
});
