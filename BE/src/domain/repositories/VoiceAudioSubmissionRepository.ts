import type { Language } from "../entities/Lesson.js";
import type {
  VoiceAudioSubmissionEntity,
  VoiceAudioSubmissionStatus,
  VoiceAudioVersion
} from "../entities/VoiceAudioSubmission.js";
import type { ContentAudio, ContentType } from "../entities/Content.js";

export interface VoiceAudioSubmissionRepository {
  create(input: {
    contentType: ContentType;
    contentId: string;
    voiceArtistUserId: string;
    voiceArtistProfileId: string;
    language: Language;
    audio: ContentAudio;
  }): Promise<VoiceAudioSubmissionEntity>;
  list(filter: {
    status?: VoiceAudioSubmissionStatus;
    voiceArtistUserId?: string;
    contentType?: ContentType;
    contentId?: string;
    language?: Language;
  }): Promise<VoiceAudioSubmissionEntity[]>;
  findById(id: string): Promise<VoiceAudioSubmissionEntity | null>;
  updateReview(
    id: string,
    input: {
      status: "accepted" | "rejected";
      reviewedBy: string;
      reviewedAt: Date;
      rejectionReason?: string;
      chosenVersion?: VoiceAudioVersion | null;
    }
  ): Promise<VoiceAudioSubmissionEntity | null>;
  /**
   * How many pending or accepted submissions each piece of content has, keyed
   * "contentType:contentId". Content recorded more than once shows up with a count above 1.
   */
  countOpenByContent(filter: { language?: Language }): Promise<Map<string, number>>;
  deleteById(id: string): Promise<boolean>;
  /** Store the denoised copy alongside the original. */
  setCleanedAudio(id: string, cleanedAudio: ContentAudio): Promise<VoiceAudioSubmissionEntity | null>;
}
