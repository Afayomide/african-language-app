"use client";

import { Button } from "@/components/ui/button";
import type { VoiceAudioSubmission, VoiceAudioVersion } from "@/types";

/** The file a reviewer hears and accepts for a given choice. */
export function submissionAudioFor(submission: VoiceAudioSubmission, version: VoiceAudioVersion) {
  return version === "cleaned" ? submission.cleanedAudio : submission.audio;
}

/**
 * What the switch starts on: the version already in the lesson for an accepted submission,
 * otherwise the cleaned copy when there is one.
 */
export function defaultAudioVersion(submission: VoiceAudioSubmission): VoiceAudioVersion {
  if (submission.status === "accepted") return submission.chosenVersion || "original";
  return submission.cleanedAudio?.url ? "cleaned" : "original";
}

/**
 * Whether this copy can be deleted: the content must keep another pending or accepted
 * recording. duplicateCount counts pending + accepted, so a rejected copy only needs one.
 */
export function canDeleteCopy(submission: VoiceAudioSubmission) {
  const openCount = submission.duplicateCount || 0;
  return submission.status === "rejected" ? openCount >= 1 : openCount > 1;
}

/** The server's reason when a request is refused, e.g. why a copy cannot be deleted. */
export function serverError(error: unknown, fallback: string) {
  const message = (error as { response?: { data?: { error?: unknown } } })?.response?.data?.error;
  return typeof message === "string" && message ? message : fallback;
}

/** Original / Cleaned toggle for one submission. Says so when no cleaned copy exists yet. */
export function AudioVersionSwitch({
  submission,
  value,
  onChange
}: {
  submission: VoiceAudioSubmission;
  value: VoiceAudioVersion;
  onChange: (version: VoiceAudioVersion) => void;
}) {
  if (!submission.cleanedAudio?.url) {
    return <span className="text-xs text-muted-foreground">Not cleaned yet</span>;
  }

  const inLesson = submission.status === "accepted" ? submission.chosenVersion || "original" : null;
  const options: { version: VoiceAudioVersion; label: string }[] = [
    { version: "original", label: "Original" },
    { version: "cleaned", label: "Cleaned" }
  ];

  return (
    <div className="inline-flex items-center gap-1" role="group" aria-label="Recording version">
      {options.map((option) => (
        <Button
          key={option.version}
          type="button"
          size="sm"
          variant={value === option.version ? "default" : "outline"}
          aria-pressed={value === option.version}
          className="h-7 px-2 text-xs"
          onClick={() => onChange(option.version)}
        >
          {option.label}
          {inLesson === option.version ? " (in lesson)" : ""}
        </Button>
      ))}
    </div>
  );
}
