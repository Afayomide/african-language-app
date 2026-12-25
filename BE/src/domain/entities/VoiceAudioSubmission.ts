import type { Language } from "./Lesson.js";
import type { ContentAudio, ContentType } from "./Content.js";

export type VoiceAudioSubmissionStatus = "pending" | "accepted" | "rejected";
export type VoiceAudioVersion = "original" | "cleaned";

export type VoiceAudioSubmissionEntity = {
  id: string;
  _id?: string;
  contentType: ContentType;
  contentId: string;
  voiceArtistUserId: string;
  voiceArtistProfileId: string;
  language: Language;
  /** The recording as the voice artist uploaded it. Never overwritten. */
  audio: ContentAudio;
  /** Denoised copy of `audio`, or undefined if the clip has not been cleaned yet. */
  cleanedAudio?: ContentAudio;
  /** Which of the two files was accepted into the lesson. */
  chosenVersion?: VoiceAudioVersion;
  status: VoiceAudioSubmissionStatus;
  rejectionReason: string;
  reviewedBy?: string;
  reviewedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
};
