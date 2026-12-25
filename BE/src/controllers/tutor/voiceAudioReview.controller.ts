import type { Response } from "express";
import { isValidId } from "../../utils/ids.js";
import type { AuthRequest } from "../../utils/authMiddleware.js";
import type { VoiceAudioVersion } from "../../domain/entities/VoiceAudioSubmission.js";
import { TutorScopeService } from "../../application/services/TutorScopeService.js";
import { AdminVoiceAudioReviewUseCases } from "../../application/use-cases/admin/voice-artist/AdminVoiceAudioReviewUseCases.js";
import { DrizzleTutorProfileRepository } from "../../infrastructure/db/drizzle/repositories/DrizzleTutorProfileRepository.js";
import { DrizzleVoiceAudioSubmissionRepository } from "../../infrastructure/db/drizzle/repositories/DrizzleVoiceAudioSubmissionRepository.js";
import { DrizzleWordRepository } from "../../infrastructure/db/drizzle/repositories/DrizzleWordRepository.js";
import { DrizzleExpressionRepository } from "../../infrastructure/db/drizzle/repositories/DrizzleExpressionRepository.js";
import { DrizzleSentenceRepository } from "../../infrastructure/db/drizzle/repositories/DrizzleSentenceRepository.js";
import { DrizzleUserRepository } from "../../infrastructure/db/drizzle/repositories/DrizzleUserRepository.js";
import { getSearchQuery, includesSearch, paginate, parsePaginationQuery } from "../../interfaces/http/utils/pagination.js";

const tutorScope = new TutorScopeService(new DrizzleTutorProfileRepository());
const submissionRepo = new DrizzleVoiceAudioSubmissionRepository();
const useCases = new AdminVoiceAudioReviewUseCases(
  submissionRepo,
  new DrizzleWordRepository(),
  new DrizzleExpressionRepository(),
  new DrizzleSentenceRepository(),
  new DrizzleUserRepository()
);

/** Which file to accept; omitted means the original, as before cleaned copies existed. */
function parseVersion(value: unknown): VoiceAudioVersion | null {
  if (value === undefined || value === null || value === "") return "original";
  return value === "original" || value === "cleaned" ? value : null;
}

function firstTranslation(translations: string[]) {
  if (!Array.isArray(translations) || translations.length === 0) return "";
  return String(translations[0] || "");
}

export async function listVoiceAudioSubmissions(req: AuthRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: "unauthorized" });
  const tutorLanguage = await tutorScope.getActiveLanguage(req.user.id);
  if (!tutorLanguage) return res.status(403).json({ error: "tutor language not configured" });

  const status = req.query.status ? String(req.query.status) : undefined;
  const contentType = req.query.contentType ? String(req.query.contentType) : undefined;
  const contentId = req.query.contentId
    ? String(req.query.contentId)
    : req.query.expressionId
      ? String(req.query.expressionId)
      : undefined;
  const paginationInput = parsePaginationQuery(req.query);
  const q = getSearchQuery(req.query);

  if (status && !["pending", "accepted", "rejected"].includes(status)) {
    return res.status(400).json({ error: "invalid status" });
  }
  if (contentType && !["word", "expression", "sentence"].includes(contentType)) {
    return res.status(400).json({ error: "invalid content type" });
  }
  if (contentId && !isValidId(contentId)) {
    return res.status(400).json({ error: "invalid content id" });
  }

  const submissions = await useCases.list({
    status: status as "pending" | "accepted" | "rejected" | undefined,
    duplicatesOnly: req.query.duplicates === "true",
    contentType: (contentType || (req.query.expressionId ? "expression" : undefined)) as "word" | "expression" | "sentence" | undefined,
    contentId,
    language: tutorLanguage
  });

  const filtered = q
    ? submissions.filter((submission) =>
        [
          submission.language,
          submission.contentType,
          submission.status,
          submission.rejectionReason,
          submission.voiceArtist?.email,
          submission.content?.text,
          submission.content ? firstTranslation(submission.content.translations) : ""
        ].some((value) => includesSearch(value, q))
      )
    : submissions;
  const paginated = paginate(filtered, paginationInput);
  return res.status(200).json({ total: filtered.length, submissions: paginated.items, pagination: paginated.pagination });
}

export async function acceptVoiceAudioSubmission(req: AuthRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: "unauthorized" });
  const tutorLanguage = await tutorScope.getActiveLanguage(req.user.id);
  if (!tutorLanguage) return res.status(403).json({ error: "tutor language not configured" });

  const { id } = req.params;
  if (!isValidId(id)) return res.status(400).json({ error: "invalid id" });
  const submission = await submissionRepo.findById(id);
  if (!submission || submission.language !== tutorLanguage) return res.status(404).json({ error: "submission not found" });

  const version = parseVersion(req.body?.version);
  if (!version) return res.status(400).json({ error: "invalid version" });
  const reviewed = await useCases.accept(id, req.user.id, version);
  if (reviewed === "version_unavailable") return res.status(409).json({ error: "this submission has no cleaned audio yet" });
  if (!reviewed) return res.status(404).json({ error: "submission not found" });
  return res.status(200).json({ submission: reviewed });
}

export async function rejectVoiceAudioSubmission(req: AuthRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: "unauthorized" });
  const tutorLanguage = await tutorScope.getActiveLanguage(req.user.id);
  if (!tutorLanguage) return res.status(403).json({ error: "tutor language not configured" });

  const { id } = req.params;
  const reason = req.body?.reason ? String(req.body.reason).trim() : "";
  if (!isValidId(id)) return res.status(400).json({ error: "invalid id" });
  if (!reason) return res.status(400).json({ error: "reason required" });
  const submission = await submissionRepo.findById(id);
  if (!submission || submission.language !== tutorLanguage) return res.status(404).json({ error: "submission not found" });

  const reviewed = await useCases.reject(id, req.user.id, reason);
  if (!reviewed) return res.status(404).json({ error: "submission not found" });
  return res.status(200).json({ submission: reviewed });
}

/** Delete one copy of content recorded more than once (see AdminVoiceAudioReviewUseCases.deleteDuplicate). */
export async function deleteVoiceAudioSubmission(req: AuthRequest, res: Response) {
  if (!req.user) return res.status(401).json({ error: "unauthorized" });
  const tutorLanguage = await tutorScope.getActiveLanguage(req.user.id);
  if (!tutorLanguage) return res.status(403).json({ error: "tutor language not configured" });

  const { id } = req.params;
  if (!isValidId(id)) return res.status(400).json({ error: "invalid id" });
  const submission = await submissionRepo.findById(id);
  if (!submission || submission.language !== tutorLanguage) return res.status(404).json({ error: "submission not found" });

  const result = await useCases.deleteDuplicate(id);
  if (result === "only_recording") {
    return res.status(409).json({ error: "this is the only recording of this content; reject it instead of deleting it" });
  }
  if (result === "in_lesson") {
    return res.status(409).json({ error: "this recording is in the lesson; accept the other copy first, then delete this one" });
  }
  if (!result) return res.status(404).json({ error: "submission not found" });
  return res.status(200).json({ deleted: true, id });
}
