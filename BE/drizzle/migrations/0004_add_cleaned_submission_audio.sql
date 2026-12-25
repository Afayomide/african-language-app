ALTER TABLE "voice_audio_submissions" ADD COLUMN "cleaned_audio" jsonb;--> statement-breakpoint
ALTER TABLE "voice_audio_submissions" ADD COLUMN "chosen_version" text;