import test from "node:test";
import assert from "node:assert/strict";
import { AdminVoiceAudioReviewUseCases } from "../application/use-cases/admin/voice-artist/AdminVoiceAudioReviewUseCases.js";
import type { VoiceAudioSubmissionEntity } from "../domain/entities/VoiceAudioSubmission.js";
import type { ContentAudio } from "../domain/entities/Content.js";

function audio(url: string): ContentAudio {
  return { provider: "manual_upload", model: "", voice: "", locale: "", format: "mp3", url, s3Key: url };
}

function setup(
  submission: VoiceAudioSubmissionEntity,
  options: { lessonUrl?: string; lessonAudio?: ContentAudio; otherAccepted?: VoiceAudioSubmissionEntity[] } = {}
) {
  const stored = { submission: { ...submission }, deleted: false };
  const deletedKeys: string[] = [];
  const sentenceAudioWrites: ContentAudio[] = [];
  const submissions = {
    findById: async () => stored.submission,
    updateReview: async (_id: string, input: Partial<VoiceAudioSubmissionEntity>) => {
      stored.submission = { ...stored.submission, ...input } as VoiceAudioSubmissionEntity;
      return stored.submission;
    },
    list: async (filter: { status?: string }) =>
      [stored.submission, ...(options.otherAccepted || [])].filter((item) => !filter.status || item.status === filter.status),
    deleteById: async () => {
      stored.deleted = true;
      return true;
    }
  };
  const sentences = {
    findById: async () => ({ id: "s1", audio: options.lessonAudio || audio(options.lessonUrl || "") }),
    updateById: async (_id: string, input: { audio: ContentAudio }) => {
      sentenceAudioWrites.push(input.audio);
      return { id: "s1" };
    }
  };
  const useCases = new AdminVoiceAudioReviewUseCases(
    submissions as never,
    {} as never,
    {} as never,
    sentences as never,
    {} as never,
    async (keys: string[]) => deletedKeys.push(...keys)
  );
  return { useCases, stored, sentenceAudioWrites, deletedKeys };
}

const base: VoiceAudioSubmissionEntity = {
  id: "sub1",
  contentType: "sentence",
  contentId: "s1",
  voiceArtistUserId: "u1",
  voiceArtistProfileId: "p1",
  language: "yoruba",
  audio: audio("original.webm"),
  cleanedAudio: audio("cleaned.mp3"),
  status: "pending",
  rejectionReason: "",
  createdAt: new Date(),
  updatedAt: new Date()
};

test("accepting the cleaned version puts the cleaned file in the lesson and keeps the original", async () => {
  const { useCases, stored, sentenceAudioWrites } = setup(base);
  const result = await useCases.accept("sub1", "admin", "cleaned");
  assert.notEqual(result, "version_unavailable");
  assert.equal(sentenceAudioWrites[0].url, "cleaned.mp3");
  assert.equal(sentenceAudioWrites[0].reviewStatus, "accepted");
  assert.equal(stored.submission.chosenVersion, "cleaned");
  assert.equal(stored.submission.audio.url, "original.webm");
});

test("accepting without a version keeps the old behaviour: the original goes in", async () => {
  const { useCases, stored, sentenceAudioWrites } = setup(base);
  await useCases.accept("sub1", "admin");
  assert.equal(sentenceAudioWrites[0].url, "original.webm");
  assert.equal(stored.submission.chosenVersion, "original");
});

test("asking for the cleaned version of an uncleaned clip changes nothing", async () => {
  const { useCases, stored, sentenceAudioWrites } = setup({ ...base, cleanedAudio: undefined });
  const result = await useCases.accept("sub1", "admin", "cleaned");
  assert.equal(result, "version_unavailable");
  assert.equal(sentenceAudioWrites.length, 0);
  assert.equal(stored.submission.status, "pending");
});

test("accepting an accepted submission again switches the lesson to the other version", async () => {
  const { useCases, stored, sentenceAudioWrites } = setup({ ...base, status: "accepted", chosenVersion: "cleaned" });
  await useCases.accept("sub1", "admin", "original");
  assert.equal(sentenceAudioWrites[0].url, "original.webm");
  assert.equal(stored.submission.chosenVersion, "original");
});

test("rejecting an accepted submission with no other recording takes its audio out of the lesson", async () => {
  const { useCases, stored, sentenceAudioWrites } = setup(
    { ...base, status: "accepted", chosenVersion: "cleaned" },
    { lessonUrl: "cleaned.mp3" }
  );
  await useCases.reject("sub1", "admin", "mispronounced");
  assert.equal(stored.submission.status, "rejected");
  assert.equal(stored.submission.chosenVersion, null);
  assert.equal(sentenceAudioWrites[0].url, "");
  assert.equal(sentenceAudioWrites[0].reviewStatus, "rejected");
});

test("rejecting an accepted submission falls back to another accepted recording of the same content", async () => {
  const other = {
    ...base,
    id: "sub2",
    status: "accepted" as const,
    chosenVersion: "cleaned" as const,
    audio: audio("other.webm"),
    cleanedAudio: audio("other.cleaned.mp3"),
    reviewedAt: new Date()
  };
  const { useCases, sentenceAudioWrites } = setup(
    { ...base, status: "accepted", chosenVersion: "original" },
    { lessonUrl: "original.webm", otherAccepted: [other] }
  );
  await useCases.reject("sub1", "admin", "background noise");
  assert.equal(sentenceAudioWrites[0].url, "other.cleaned.mp3");
  assert.equal(sentenceAudioWrites[0].reviewStatus, "accepted");
});

test("rejecting an accepted submission the lesson no longer plays leaves the lesson alone", async () => {
  const { useCases, stored, sentenceAudioWrites } = setup(
    { ...base, status: "accepted", chosenVersion: "original" },
    { lessonUrl: "someone-else.mp3" }
  );
  await useCases.reject("sub1", "admin", "duplicate");
  assert.equal(stored.submission.status, "rejected");
  assert.equal(sentenceAudioWrites.length, 0);
});

test("rejecting a pending second take leaves a lesson that plays an accepted recording alone", async () => {
  const lessonAudio = { ...audio("accepted.mp3"), referenceType: "human_reference" as const, reviewStatus: "accepted" as const };
  const { useCases, stored, sentenceAudioWrites } = setup(base, { lessonAudio });
  await useCases.reject("sub1", "admin", "duplicate take");
  assert.equal(stored.submission.status, "rejected");
  assert.equal(sentenceAudioWrites.length, 0);
});

const acceptedTwin = {
  ...base,
  id: "sub2",
  status: "accepted" as const,
  chosenVersion: "cleaned" as const,
  audio: audio("twin.webm"),
  cleanedAudio: audio("twin.cleaned.mp3"),
  reviewedAt: new Date()
};

test("deleting the copy the lesson plays hands the lesson to the other accepted copy and removes both files", async () => {
  const { useCases, stored, sentenceAudioWrites, deletedKeys } = setup(
    { ...base, status: "accepted", chosenVersion: "cleaned" },
    { lessonUrl: "cleaned.mp3", otherAccepted: [acceptedTwin] }
  );
  const result = await useCases.deleteDuplicate("sub1");
  assert.equal(typeof result, "object");
  assert.equal(stored.deleted, true);
  assert.equal(sentenceAudioWrites[0].url, "twin.cleaned.mp3");
  assert.deepEqual(deletedKeys, ["original.webm", "cleaned.mp3"]);
});

test("deleting a copy the lesson does not play leaves the lesson alone", async () => {
  const { useCases, stored, sentenceAudioWrites } = setup(base, {
    lessonUrl: "twin.cleaned.mp3",
    otherAccepted: [acceptedTwin]
  });
  await useCases.deleteDuplicate("sub1");
  assert.equal(stored.deleted, true);
  assert.equal(sentenceAudioWrites.length, 0);
});

test("the only recording of something cannot be deleted", async () => {
  const { useCases, stored, deletedKeys } = setup(base);
  assert.equal(await useCases.deleteDuplicate("sub1"), "only_recording");
  assert.equal(stored.deleted, false);
  assert.equal(deletedKeys.length, 0);
});

test("the lesson's copy cannot be deleted while the other copy is only pending", async () => {
  const pendingTwin = { ...acceptedTwin, status: "pending" as const, chosenVersion: undefined };
  const { useCases, stored } = setup(
    { ...base, status: "accepted", chosenVersion: "original" },
    { lessonUrl: "original.webm", otherAccepted: [pendingTwin] }
  );
  assert.equal(await useCases.deleteDuplicate("sub1"), "in_lesson");
  assert.equal(stored.deleted, false);
});
