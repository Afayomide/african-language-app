import VoiceAudioSubmissionModel from "../../../../models/voice/VoiceAudioSubmission.js";
import type { VoiceAudioSubmissionEntity } from "../../../../domain/entities/VoiceAudioSubmission.js";
import type { VoiceAudioSubmissionRepository } from "../../../../domain/repositories/VoiceAudioSubmissionRepository.js";
import { mapContentAudio } from "./mapContentAudio.js";

function toEntity(doc: any): VoiceAudioSubmissionEntity {
  return {
    id: doc._id.toString(),
    _id: doc._id.toString(),
    contentType: doc.contentType,
    contentId: doc.contentId.toString(),
    voiceArtistUserId: doc.voiceArtistUserId.toString(),
    voiceArtistProfileId: doc.voiceArtistProfileId.toString(),
    language: doc.language,
    audio: mapContentAudio(doc.audio),
    status: doc.status,
    rejectionReason: String(doc.rejectionReason || ""),
    reviewedBy: doc.reviewedBy ? doc.reviewedBy.toString() : undefined,
    reviewedAt: doc.reviewedAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt
  };
}

export class MongooseVoiceAudioSubmissionRepository implements VoiceAudioSubmissionRepository {
  async create(input: {
    contentType: "word" | "expression" | "sentence";
    contentId: string;
    voiceArtistUserId: string;
    voiceArtistProfileId: string;
    language: "yoruba" | "igbo" | "hausa" | "pidgin";
    audio: VoiceAudioSubmissionEntity["audio"];
  }): Promise<VoiceAudioSubmissionEntity> {
    const created = await VoiceAudioSubmissionModel.create(input);
    return toEntity(created);
  }

  async list(filter: {
    status?: "pending" | "accepted" | "rejected";
    voiceArtistUserId?: string;
    contentType?: "word" | "expression" | "sentence";
    contentId?: string;
    language?: "yoruba" | "igbo" | "hausa" | "pidgin";
  }): Promise<VoiceAudioSubmissionEntity[]> {
    const query: Record<string, unknown> = {};
    if (filter.status) query.status = filter.status;
    if (filter.voiceArtistUserId) query.voiceArtistUserId = filter.voiceArtistUserId;
    if (filter.contentType) query.contentType = filter.contentType;
    if (filter.contentId) query.contentId = filter.contentId;
    if (filter.language) query.language = filter.language;

    const submissions = await VoiceAudioSubmissionModel.find(query).sort({ createdAt: -1 }).lean();
    return submissions.map(toEntity);
  }

  async findById(id: string): Promise<VoiceAudioSubmissionEntity | null> {
    const submission = await VoiceAudioSubmissionModel.findById(id);
    return submission ? toEntity(submission) : null;
  }

  async updateReview(
    id: string,
    input: {
      status: "accepted" | "rejected";
      reviewedBy: string;
      reviewedAt: Date;
      rejectionReason?: string;
    }
  ): Promise<VoiceAudioSubmissionEntity | null> {
    const updated = await VoiceAudioSubmissionModel.findByIdAndUpdate(
      id,
      {
        status: input.status,
        reviewedBy: input.reviewedBy,
        reviewedAt: input.reviewedAt,
        rejectionReason: input.rejectionReason || ""
      },
      { new: true }
    );

    return updated ? toEntity(updated) : null;
  }

  // Mongo is the legacy store, kept only for migration checks; cleaned audio lives in Postgres.
  async countOpenByContent(): Promise<Map<string, number>> {
    throw new Error("countOpenByContent is not supported on the legacy Mongo store");
  }

  async deleteById(): Promise<boolean> {
    throw new Error("deleteById is not supported on the legacy Mongo store");
  }

  async setCleanedAudio(): Promise<VoiceAudioSubmissionEntity | null> {
    throw new Error("setCleanedAudio is not supported on the legacy Mongo store");
  }
}
