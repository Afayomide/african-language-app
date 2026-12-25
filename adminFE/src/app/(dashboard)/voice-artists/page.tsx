'use client'

import { useEffect, useState } from "react";
import { voiceArtistService, voiceAudioService } from "@/services";
import type { VoiceArtist, VoiceAudioSubmission, VoiceAudioVersion } from "@/types";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { Play, X } from "lucide-react";
import { DataTableControls } from "@/components/common/data-table-controls";
import {
  AudioVersionSwitch,
  canDeleteCopy,
  defaultAudioVersion,
  serverError,
  submissionAudioFor
} from "@/components/common/audio-version-switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { activeStatusBadgeClass, reviewStatusBadgeClass } from "@/lib/status-badge";

type SubmissionStatus = "pending" | "accepted" | "rejected";
const STATUS_LABEL: Record<SubmissionStatus, string> = { pending: "Pending", accepted: "Accepted", rejected: "Rejected" };

export default function VoiceArtistsPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [voiceArtists, setVoiceArtists] = useState<VoiceArtist[]>([]);
  const [submissions, setSubmissions] = useState<VoiceAudioSubmission[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [artistSearch, setArtistSearch] = useState("");
  const [artistPage, setArtistPage] = useState(1);
  const [artistLimit, setArtistLimit] = useState(20);
  const [artistTotal, setArtistTotal] = useState(0);
  const [artistTotalPages, setArtistTotalPages] = useState(1);
  const [submissionSearch, setSubmissionSearch] = useState("");
  const [submissionPage, setSubmissionPage] = useState(1);
  const [submissionLimit, setSubmissionLimit] = useState(20);
  const [submissionTotal, setSubmissionTotal] = useState(0);
  const [submissionTotalPages, setSubmissionTotalPages] = useState(1);
  // One inline player at a time; opening another row's player closes this one.
  const [playingSubmissionId, setPlayingSubmissionId] = useState<string | null>(null);
  // Submissions with an accept or reject request in flight, so their buttons can't be pressed twice.
  const [reviewingIds, setReviewingIds] = useState<Set<string>>(new Set());
  // Pending is the review queue; accepted lets a reviewer switch a lesson to the other version.
  const [submissionStatus, setSubmissionStatus] = useState<SubmissionStatus>("pending");
  // Only content recorded more than once (pending or accepted), with its recordings side by side.
  const [duplicatesOnly, setDuplicatesOnly] = useState(false);
  // The Original / Cleaned choice per row; rows not in here use defaultAudioVersion.
  const [versionById, setVersionById] = useState<Record<string, VoiceAudioVersion>>({});

  function versionOf(submission: VoiceAudioSubmission) {
    return versionById[submission.id] || defaultAudioVersion(submission);
  }

  async function fetchData() {
    setIsLoading(true);
    try {
      const [artistsData, submissionsData] = await Promise.all([
        voiceArtistService.listVoiceArtistsPage({
          status: "all",
          q: artistSearch || undefined,
          page: artistPage,
          limit: artistLimit
        }),
        voiceAudioService.listSubmissionsPage({
          status: submissionStatus,
          duplicates: duplicatesOnly || undefined,
          q: submissionSearch || undefined,
          page: submissionPage,
          limit: submissionLimit
        })
      ]);
      setVoiceArtists(artistsData.items);
      setSubmissions(submissionsData.items);
      setArtistTotal(artistsData.total);
      setArtistTotalPages(artistsData.pagination.totalPages);
      setSubmissionTotal(submissionsData.total);
      setSubmissionTotalPages(submissionsData.pagination.totalPages);
    } catch (error) {
      toast.error("Failed to load voice artist data")
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    fetchData();
  }, [artistPage, artistSearch, submissionPage, submissionSearch, submissionStatus, duplicatesOnly]);

  useEffect(() => {
    setArtistPage(1);
  }, [artistSearch]);

  useEffect(() => {
    setSubmissionPage(1);
  }, [submissionSearch]);

  useEffect(() => {
    const aq = searchParams.get("aq") || "";
    const ap = Number(searchParams.get("ap") || "1");
    const al = Number(searchParams.get("al") || "20");
    const sq = searchParams.get("sq") || "";
    const sp = Number(searchParams.get("sp") || "1");
    const sl = Number(searchParams.get("sl") || "20");
    setArtistSearch(aq);
    setArtistPage(Number.isInteger(ap) && ap > 0 ? ap : 1);
    setArtistLimit([10, 20, 50].includes(al) ? al : 20);
    setSubmissionSearch(sq);
    setSubmissionPage(Number.isInteger(sp) && sp > 0 ? sp : 1);
    setSubmissionLimit([10, 20, 50].includes(sl) ? sl : 20);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(searchParams.toString());
    if (artistSearch) params.set("aq", artistSearch);
    else params.delete("aq");
    params.set("ap", String(artistPage));
    params.set("al", String(artistLimit));
    if (submissionSearch) params.set("sq", submissionSearch);
    else params.delete("sq");
    params.set("sp", String(submissionPage));
    params.set("sl", String(submissionLimit));
    const nextQuery = params.toString();
    if (nextQuery === searchParams.toString()) return;
    router.replace(`${pathname}?${nextQuery}`);
  }, [
    artistSearch,
    artistPage,
    artistLimit,
    submissionSearch,
    submissionPage,
    submissionLimit,
    pathname,
    router,
    searchParams
  ]);

  async function handleActivate(id: string) {
    try {
      await voiceArtistService.activateVoiceArtist(id);
      toast.success("Voice artist activated");
      fetchData();
    } catch (error) {
      toast.error("Failed to activate voice artist")
    }
  }

  async function handleDeactivate(id: string) {
    try {
      await voiceArtistService.deactivateVoiceArtist(id);
      toast.success("Voice artist deactivated");
      fetchData();
    } catch (error) {
      toast.error("Failed to deactivate voice artist")
    }
  }

  async function handleDelete(id: string) {
    try {
      await voiceArtistService.deleteVoiceArtist(id);
      toast.success("Voice artist deleted");
      fetchData();
    } catch (error) {
      toast.error("Failed to delete voice artist")
    }
  }

  // Refill the list without the loading state, once rows have been reviewed away.
  async function refreshSubmissionsQuietly() {
    try {
      const data = await voiceAudioService.listSubmissionsPage({
        status: submissionStatus,
        duplicates: duplicatesOnly || undefined,
        q: submissionSearch || undefined,
        page: submissionPage,
        limit: submissionLimit
      });
      setSubmissions(data.items);
      setSubmissionTotal(data.total);
      setSubmissionTotalPages(data.pagination.totalPages);
    } catch {
      // The reviewed row is already gone; the next page change reloads the rest.
    }
  }

  // A reviewed submission is no longer pending: drop its row in place instead of reloading the page.
  function removeReviewedSubmission(id: string) {
    const remaining = submissions.filter((submission) => submission.id !== id);
    const nextTotal = Math.max(0, submissionTotal - 1);
    setSubmissions(remaining);
    setSubmissionTotal(nextTotal);
    setSubmissionTotalPages(Math.max(1, Math.ceil(nextTotal / submissionLimit)));
    setRejectReasons((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    if (playingSubmissionId === id) setPlayingSubmissionId(null);
    // Reviewing one recording changes how many times its content counts as recorded.
    if (duplicatesOnly) {
      void refreshSubmissionsQuietly();
      return;
    }
    if (remaining.length === 0 && nextTotal > 0) {
      const lastPage = Math.ceil(nextTotal / submissionLimit);
      // Emptied the last page: step back a page (the page change loads it). Otherwise refill this page.
      if (submissionPage > lastPage) setSubmissionPage(lastPage);
      else void refreshSubmissionsQuietly();
    }
  }

  function setReviewing(id: string, isReviewing: boolean) {
    setReviewingIds((prev) => {
      const next = new Set(prev);
      if (isReviewing) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function handleAccept(submission: VoiceAudioSubmission) {
    const { id } = submission;
    const version = versionOf(submission);
    setReviewing(id, true);
    try {
      const reviewed = await voiceAudioService.acceptSubmission(id, version);
      if (submission.status === "pending") {
        toast.success(`Accepted the ${version} recording`);
        removeReviewedSubmission(id);
      } else {
        toast.success(`The lesson now uses the ${version} recording`);
        setSubmissions((prev) =>
          prev.map((item) => (item.id === id ? { ...item, chosenVersion: reviewed.chosenVersion } : item))
        );
      }
    } catch (error) {
      toast.error("Failed to accept submission")
    } finally {
      setReviewing(id, false);
    }
  }

  async function handleReject(id: string) {
    const reason = rejectReasons[id]?.trim() || "";
    if (!reason) {
      toast.error("Rejection reason is required");
      return;
    }

    setReviewing(id, true);
    try {
      await voiceAudioService.rejectSubmission(id, reason);
      toast.success(
        submissions.find((item) => item.id === id)?.status === "accepted"
          ? "Rejected and taken out of the lesson"
          : "Submission rejected"
      );
      removeReviewedSubmission(id);
    } catch (error) {
      toast.error("Failed to reject submission")
    } finally {
      setReviewing(id, false);
    }
  }

  async function handleDeleteCopy(submission: VoiceAudioSubmission) {
    if (!window.confirm("Delete this copy? The recording and its cleaned version are removed for good. If the lesson plays this copy, it switches to the other accepted copy.")) return;
    setReviewing(submission.id, true);
    try {
      await voiceAudioService.deleteSubmission(submission.id);
      toast.success("Copy deleted");
      removeReviewedSubmission(submission.id);
    } catch (error) {
      toast.error(serverError(error, "Failed to delete this copy"));
    } finally {
      setReviewing(submission.id, false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-4xl font-extrabold tracking-tight text-foreground">Voice Artists</h1>
        <p className="text-muted-foreground font-medium">Manage voice artist accounts and audio review workflow.</p>
      </div>

      <div className="rounded-2xl border p-4 bg-card">
        <p className="font-semibold">
          {duplicatesOnly ? "Recorded more than once" : `${STATUS_LABEL[submissionStatus]} audio submissions`}: {submissionTotal}
        </p>
      </div>

      <div className="overflow-hidden rounded-3xl border-2 border-primary/10 bg-card shadow-xl">
        <div className="px-6 py-4 border-b font-bold">Voice Artist Accounts</div>
        <div className="px-6 pt-4">
          <DataTableControls
            search={artistSearch}
            onSearchChange={setArtistSearch}
            page={artistPage}
            limit={artistLimit}
            onLimitChange={(value) => {
              setArtistLimit(value);
              setArtistPage(1);
            }}
            totalPages={artistTotalPages}
            total={artistTotal}
            label="Search voice artists"
            onPrev={() => setArtistPage((prev) => Math.max(1, prev - 1))}
            onNext={() => setArtistPage((prev) => Math.min(artistTotalPages, prev + 1))}
          />
        </div>
        <Table>
          <TableHeader className="bg-primary/5">
            <TableRow>
              <TableHead className="font-bold text-primary pl-8">Email</TableHead>
              <TableHead className="font-bold text-primary">Display Name</TableHead>
              <TableHead className="font-bold text-primary">Language</TableHead>
              <TableHead className="font-bold text-primary">Status</TableHead>
              <TableHead className="text-right font-bold text-primary pr-8">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={5} className="h-24 text-center">Loading...</TableCell>
              </TableRow>
            ) : voiceArtists.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="h-24 text-center">No voice artists found.</TableCell>
              </TableRow>
            ) : (
              voiceArtists.map((artist) => (
                <TableRow key={artist.id} className="group transition-colors hover:bg-secondary/30">
                  <TableCell className="pl-8 font-bold text-foreground">{artist.email}</TableCell>
                  <TableCell>{artist.displayName || "-"}</TableCell>
                  <TableCell className="capitalize">{artist.language}</TableCell>
                  <TableCell>
                    <Badge className={artist.isActive ? activeStatusBadgeClass("active") : reviewStatusBadgeClass("pending")}>
                      {artist.isActive ? "active" : "pending"}
                    </Badge>
                  </TableCell>
                  <TableCell className="pr-8 text-right space-x-2">
                    {artist.isActive ? (
                      <Button variant="outline" size="sm" onClick={() => handleDeactivate(artist.id)}>
                        Deactivate
                      </Button>
                    ) : (
                      <Button size="sm" onClick={() => handleActivate(artist.id)}>
                        Activate
                      </Button>
                    )}
                    <Button variant="destructive" size="sm" onClick={() => handleDelete(artist.id)}>
                      Delete
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <div className="overflow-hidden rounded-3xl border-2 border-primary/10 bg-card shadow-xl">
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b">
          <span className="font-bold">Audio Submissions</span>
          <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={duplicatesOnly ? "default" : "outline"}
            aria-pressed={duplicatesOnly}
            onClick={() => {
              setDuplicatesOnly((prev) => !prev);
              setSubmissionPage(1);
              setPlayingSubmissionId(null);
            }}
          >
            Recorded more than once
          </Button>
          <Select
            value={submissionStatus}
            onValueChange={(value) => {
              setSubmissionStatus(value as SubmissionStatus);
              setSubmissionPage(1);
              setPlayingSubmissionId(null);
            }}
          >
            <SelectTrigger className="w-[180px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="accepted">Accepted</SelectItem>
              <SelectItem value="rejected">Rejected</SelectItem>
            </SelectContent>
          </Select>
          </div>
        </div>
        <div className="px-6 pt-4">
          <DataTableControls
            search={submissionSearch}
            onSearchChange={setSubmissionSearch}
            page={submissionPage}
            limit={submissionLimit}
            onLimitChange={(value) => {
              setSubmissionLimit(value);
              setSubmissionPage(1);
            }}
            totalPages={submissionTotalPages}
            total={submissionTotal}
            label="Search submissions"
            onPrev={() => setSubmissionPage((prev) => Math.max(1, prev - 1))}
            onNext={() => setSubmissionPage((prev) => Math.min(submissionTotalPages, prev + 1))}
          />
        </div>
        <Table>
          <TableHeader className="bg-primary/5">
            <TableRow>
              <TableHead className="font-bold text-primary pl-8">Content</TableHead>
              <TableHead className="font-bold text-primary">Type</TableHead>
              <TableHead className="font-bold text-primary">Voice Artist</TableHead>
              <TableHead className="font-bold text-primary">Language</TableHead>
              <TableHead className="font-bold text-primary">Audio</TableHead>
              <TableHead className="font-bold text-primary">Reject Reason</TableHead>
              <TableHead className="text-right font-bold text-primary pr-8">Review</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center">Loading...</TableCell>
              </TableRow>
            ) : submissions.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="h-24 text-center">
                  {duplicatesOnly
                    ? `No ${submissionStatus} recordings of content recorded more than once.`
                    : `No ${submissionStatus} submissions.`}
                </TableCell>
              </TableRow>
            ) : (
              submissions.map((submission) => (
                <TableRow key={submission.id} className="group transition-colors hover:bg-secondary/30">
                  <TableCell className="pl-8">
                    <div className="font-semibold">{submission.content?.text || "-"}</div>
                    <div className="text-xs text-muted-foreground">
                      {submission.content?.selectedTranslation || submission.content?.translations?.[0] || ""}
                    </div>
                    {(submission.duplicateCount || 0) > 1 && (
                      <Badge variant="outline" className="mt-1">
                        Recorded {submission.duplicateCount}×
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="capitalize">{submission.contentType}</TableCell>
                  <TableCell>{submission.voiceArtist?.email || "-"}</TableCell>
                  <TableCell className="capitalize">{submission.language}</TableCell>
                  <TableCell>
                    {!submission.audio?.url ? (
                      <span className="text-sm text-muted-foreground">No audio</span>
                    ) : (
                    <div className="space-y-2">
                    <AudioVersionSwitch
                      submission={submission}
                      value={versionOf(submission)}
                      onChange={(version) => setVersionById((prev) => ({ ...prev, [submission.id]: version }))}
                    />
                    {playingSubmissionId === submission.id ? (
                      <div className="flex items-center gap-2">
                        {/* Keyed on the file so switching version reloads and plays the other one. */}
                        <audio
                          key={submissionAudioFor(submission, versionOf(submission))?.url}
                          src={submissionAudioFor(submission, versionOf(submission))?.url}
                          controls
                          autoPlay
                          className="h-9 w-64 max-w-full"
                          onError={() => toast.error("Could not play this recording")}
                        />
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Close player"
                          onClick={() => setPlayingSubmissionId(null)}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ) : (
                      <Button variant="outline" size="sm" onClick={() => setPlayingSubmissionId(submission.id)}>
                        <Play className="h-4 w-4" />
                        Play
                      </Button>
                    )}
                    </div>
                    )}
                  </TableCell>
                  <TableCell>
                    {submission.status === "rejected" ? (
                      <span className="text-sm text-muted-foreground">{submission.rejectionReason || "-"}</span>
                    ) : (
                    <Input
                      placeholder="Reason to retake"
                      value={rejectReasons[submission.id] || ""}
                      onChange={(event) =>
                        setRejectReasons((prev) => ({ ...prev, [submission.id]: event.target.value }))
                      }
                    />
                    )}
                  </TableCell>
                  <TableCell className="pr-8 text-right space-x-2">
                    {submission.status === "pending" ? (
                      <>
                        <Button size="sm" disabled={reviewingIds.has(submission.id)} onClick={() => handleAccept(submission)}>
                          Accept {versionOf(submission)}
                        </Button>
                        <Button
                          variant="destructive"
                          size="sm"
                          disabled={reviewingIds.has(submission.id)}
                          onClick={() => handleReject(submission.id)}
                        >
                          Reject
                        </Button>
                      </>
                    ) : submission.status === "accepted" ? (
                      <>
                        <Button
                          size="sm"
                          disabled={
                            reviewingIds.has(submission.id) ||
                            versionOf(submission) === (submission.chosenVersion || "original")
                          }
                          onClick={() => handleAccept(submission)}
                        >
                          Use {versionOf(submission)} in lesson
                        </Button>
                        <Button
                          variant="destructive"
                          size="sm"
                          disabled={reviewingIds.has(submission.id)}
                          onClick={() => handleReject(submission.id)}
                        >
                          Reject
                        </Button>
                      </>
                    ) : (
                      <Badge className={reviewStatusBadgeClass("rejected")}>rejected</Badge>
                    )}
                    {canDeleteCopy(submission) && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-destructive"
                        disabled={reviewingIds.has(submission.id)}
                        onClick={() => handleDeleteCopy(submission)}
                      >
                        Delete copy
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
