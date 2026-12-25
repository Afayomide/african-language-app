import type { ContentAudio, ContentType } from "../../../../domain/entities/Content.js";
import type { VoiceAudioSubmissionEntity, VoiceAudioVersion } from "../../../../domain/entities/VoiceAudioSubmission.js";
import type { UserRepository } from "../../../../domain/repositories/UserRepository.js";
import type { VoiceAudioSubmissionRepository } from "../../../../domain/repositories/VoiceAudioSubmissionRepository.js";
import type { WordRepository } from "../../../../domain/repositories/WordRepository.js";
import type { ExpressionRepository } from "../../../../domain/repositories/ExpressionRepository.js";
import type { SentenceRepository } from "../../../../domain/repositories/SentenceRepository.js";
import { ContentLookupService } from "../../../services/ContentLookupService.js";
import { deleteObjects } from "../../../../services/storage/s3.js";

export class AdminVoiceAudioReviewUseCases {
  private readonly contentLookup: ContentLookupService;

  constructor(
    private readonly submissions: VoiceAudioSubmissionRepository,
    private readonly words: WordRepository,
    private readonly expressions: ExpressionRepository,
    private readonly sentences: SentenceRepository,
    private readonly users: UserRepository,
    // Removes stored files; injectable so tests never reach real storage.
    private readonly deleteFiles: (keys: string[]) => Promise<unknown> = deleteObjects
  ) {
    this.contentLookup = new ContentLookupService(words, expressions, sentences);
  }

  async list(filter: {
    status?: "pending" | "accepted" | "rejected";
    voiceArtistUserId?: string;
    contentType?: ContentType;
    contentId?: string;
    language?: "yoruba" | "igbo" | "hausa" | "pidgin";
    /** Only content with more than one pending or accepted recording, grouped together. */
    duplicatesOnly?: boolean;
  }) {
    const { duplicatesOnly, ...listFilter } = filter;
    const [listed, openCounts] = await Promise.all([
      this.submissions.list(listFilter),
      this.submissions.countOpenByContent({ language: filter.language })
    ]);
    const duplicateCountOf = (item: { contentType: string; contentId: string }) =>
      openCounts.get(`${item.contentType}:${item.contentId}`) || 0;
    const submissions = duplicatesOnly
      ? listed
          .filter((item) => duplicateCountOf(item) > 1)
          // Keep each content's recordings next to each other, newest content group first.
          .sort((a, b) =>
            a.contentId === b.contentId
              ? b.createdAt.getTime() - a.createdAt.getTime()
              : `${b.contentType}:${b.contentId}`.localeCompare(`${a.contentType}:${a.contentId}`)
          )
      : listed;
    const users = await this.users.findByIds(submissions.map((item) => item.voiceArtistUserId));
    const contentByKey = await this.contentLookup.findMany(
      submissions.map((item) => ({ type: item.contentType, id: item.contentId }))
    );
    const userById = new Map(users.map((user) => [user.id, user]));

    return submissions.map((item) => ({
      ...item,
      // Pending + accepted recordings of this same content; above 1 means recorded more than once.
      duplicateCount: duplicateCountOf(item),
      content: contentByKey.get(`${item.contentType}:${item.contentId}`) || null,
      voiceArtist: userById.get(item.voiceArtistUserId)
        ? {
            id: userById.get(item.voiceArtistUserId)?.id,
            email: userById.get(item.voiceArtistUserId)?.email
          }
        : null
    }));
  }

  /**
   * Put the submission's original or cleaned file into the lesson. Accepting an already
   * accepted submission again with the other version is how a reviewer switches it.
   */
  async accept(submissionId: string, adminUserId: string, version: VoiceAudioVersion = "original") {
    const submission = await this.submissions.findById(submissionId);
    if (!submission) return null;
    const chosenAudio = version === "cleaned" ? submission.cleanedAudio : submission.audio;
    if (!chosenAudio?.url) return "version_unavailable" as const;

    const reviewed = await this.submissions.updateReview(submission.id, {
      status: "accepted",
      reviewedBy: adminUserId,
      reviewedAt: new Date(),
      chosenVersion: version
    });
    if (!reviewed) return null;

    await this.contentLookup.updateAudioByRef(reviewed.contentType, reviewed.contentId, {
      ...chosenAudio,
      referenceType: "human_reference",
      workflowStatus: "accepted",
      reviewStatus: "accepted"
    });
    return reviewed;
  }

  /**
   * Reject a pending submission, or take back an accepted one. Taking one back removes its
   * file from the lesson: the lesson falls back to another accepted recording of the same
   * content if there is one, and otherwise has no audio until a new recording is accepted.
   */
  async reject(submissionId: string, adminUserId: string, reason: string) {
    const submission = await this.submissions.findById(submissionId);
    if (!submission) return null;
    const wasAccepted = submission.status === "accepted";

    const reviewed = await this.submissions.updateReview(submission.id, {
      status: "rejected",
      reviewedBy: adminUserId,
      reviewedAt: new Date(),
      rejectionReason: reason,
      chosenVersion: null
    });
    if (!reviewed) return null;

    const content = await this.contentLookup.findByRef(reviewed.contentType, reviewed.contentId);
    if (!content) return reviewed;

    if (wasAccepted) {
      // A superseded acceptance is not what the lesson plays; leave the lesson alone.
      if (!this.isInLesson(submission, content.audio?.url)) return reviewed;
      const fallback = await this.otherAcceptedAudio(reviewed);
      await this.contentLookup.updateAudioByRef(
        reviewed.contentType,
        reviewed.contentId,
        fallback
          ? { ...asLessonAudio(fallback), ...(content.audio?.reRecordRequested ? { reRecordRequested: true } : {}) }
          : NO_LESSON_AUDIO
      );
      return reviewed;
    }

    // Rejecting a pending take must not touch a lesson that already plays an accepted recording.
    if (hasAcceptedHumanAudio(content.audio)) return reviewed;
    await this.contentLookup.updateAudioByRef(reviewed.contentType, reviewed.contentId, {
      ...content.audio,
      workflowStatus: "requested",
      reviewStatus: "rejected",
      referenceType: content.audio?.referenceType || "none"
    });
    return reviewed;
  }

  /**
   * Delete one copy of content that was recorded more than once: the submission row and its
   * original and cleaned files. The content must keep at least one other pending or accepted
   * recording. If the lesson plays this copy, another accepted recording takes its place; with
   * none, the delete is refused so the lesson never loses its audio this way.
   */
  async deleteDuplicate(submissionId: string) {
    const submission = await this.submissions.findById(submissionId);
    if (!submission) return null;

    const siblings = (
      await this.submissions.list({ contentType: submission.contentType, contentId: submission.contentId })
    ).filter((item) => item.id !== submission.id);
    if (!siblings.some((item) => item.status !== "rejected")) return "only_recording" as const;

    const content = await this.contentLookup.findByRef(submission.contentType, submission.contentId);
    if (content && this.isInLesson(submission, content.audio?.url)) {
      const fallback = await this.otherAcceptedAudio(submission);
      if (!fallback) return "in_lesson" as const;
      await this.contentLookup.updateAudioByRef(submission.contentType, submission.contentId, asLessonAudio(fallback));
    }

    await this.submissions.deleteById(submission.id);
    try {
      await this.deleteFiles([submission.audio?.s3Key, submission.cleanedAudio?.s3Key].filter(Boolean) as string[]);
    } catch (error) {
      // The row is gone, so nothing points at these files any more; a leftover object only costs storage.
      console.error(`Could not delete files of submission ${submission.id}`, error);
    }
    return submission;
  }

  private isInLesson(submission: VoiceAudioSubmissionEntity, lessonUrl: string | undefined) {
    return Boolean(lessonUrl) && [submission.audio?.url, submission.cleanedAudio?.url].includes(lessonUrl);
  }

  /** The most recently accepted other recording of the same content, in the version chosen for it. */
  private async otherAcceptedAudio(submission: VoiceAudioSubmissionEntity) {
    const others = await this.submissions.list({
      status: "accepted",
      contentType: submission.contentType,
      contentId: submission.contentId
    });
    return others
      .filter((item) => item.id !== submission.id)
      .sort((a, b) => (b.reviewedAt?.getTime() || 0) - (a.reviewedAt?.getTime() || 0))
      .map((item) => (item.chosenVersion === "cleaned" ? item.cleanedAudio : item.audio))
      .find((audio): audio is ContentAudio => Boolean(audio?.url));
  }
}

function hasAcceptedHumanAudio(audio: ContentAudio | undefined) {
  return Boolean(audio?.url && audio.referenceType === "human_reference" && audio.reviewStatus === "accepted");
}

function asLessonAudio(audio: ContentAudio): ContentAudio {
  return { ...audio, referenceType: "human_reference", workflowStatus: "accepted", reviewStatus: "accepted" };
}

/** What a lesson item holds once its only accepted recording is taken back. */
const NO_LESSON_AUDIO: ContentAudio = {
  provider: "",
  model: "",
  voice: "",
  locale: "",
  format: "",
  url: "",
  s3Key: "",
  referenceType: "none",
  workflowStatus: "requested",
  reviewStatus: "rejected"
};
