'use client'

import { useEffect, useRef, useState } from "react"
import { tutorVoiceAudioService } from "@/services"
import { VoiceAudioSubmission, VoiceAudioVersion } from "@/types"
import { toast } from "sonner"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { DataTableControls } from "@/components/common/data-table-controls"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { reviewStatusBadgeClass } from "@/lib/status-badge"
import {
  AudioVersionSwitch,
  canDeleteCopy,
  defaultAudioVersion,
  serverError,
  submissionAudioFor
} from "@/components/common/audio-version-switch"

export default function TutorVoiceAudioPage() {
  const [items, setItems] = useState<VoiceAudioSubmission[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "accepted" | "rejected">("pending")
  const [search, setSearch] = useState("")
  // Only content recorded more than once (pending or accepted), with its recordings side by side.
  const [duplicatesOnly, setDuplicatesOnly] = useState(false)
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(20)
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [rejectingId, setRejectingId] = useState<string | null>(null)
  const [rejectReason, setRejectReason] = useState("")
  // The Original / Cleaned choice per row; rows not in here use defaultAudioVersion.
  const [versionById, setVersionById] = useState<Record<string, VoiceAudioVersion>>({})
  // One recording at a time, so comparing versions never plays two over each other.
  const playingRef = useRef<HTMLAudioElement | null>(null)

  function versionOf(submission: VoiceAudioSubmission) {
    return versionById[submission.id] || defaultAudioVersion(submission)
  }

  async function fetchSubmissions() {
    setIsLoading(true)
    try {
      const data = await tutorVoiceAudioService.listSubmissions({
        status: statusFilter === "all" ? undefined : statusFilter,
        duplicates: duplicatesOnly || undefined,
        q: search || undefined,
        page,
        limit
      })
      setItems(data.items)
      setTotal(data.total)
      setTotalPages(data.pagination.totalPages)
    } catch (error) {
      toast.error("Failed to load submissions")
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    fetchSubmissions()
  }, [statusFilter, search, page, limit, duplicatesOnly])

  useEffect(() => {
    setPage(1)
  }, [statusFilter, search, duplicatesOnly])

  async function handleAccept(submission: VoiceAudioSubmission) {
    const version = versionOf(submission)
    try {
      await tutorVoiceAudioService.acceptSubmission(submission.id, version)
      toast.success(
        submission.status === "pending"
          ? `Accepted the ${version} recording`
          : `The lesson now uses the ${version} recording`
      )
      fetchSubmissions()
    } catch (error) {
      toast.error("Failed to accept submission")
    }
  }

  async function submitReject() {
    if (!rejectingId) return
    if (!rejectReason.trim()) {
      toast.error("Rejection reason is required")
      return
    }

    try {
      await tutorVoiceAudioService.rejectSubmission(rejectingId, rejectReason.trim())
      toast.success(
        items.find((item) => item.id === rejectingId)?.status === "accepted"
          ? "Rejected and taken out of the lesson"
          : "Submission rejected"
      )
      setRejectingId(null)
      setRejectReason("")
      fetchSubmissions()
    } catch (error) {
      toast.error("Failed to reject submission")
    }
  }

  async function handleDeleteCopy(submission: VoiceAudioSubmission) {
    if (!window.confirm("Delete this copy? The recording and its cleaned version are removed for good. If the lesson plays this copy, it switches to the other accepted copy.")) return
    try {
      await tutorVoiceAudioService.deleteSubmission(submission.id)
      toast.success("Copy deleted")
      fetchSubmissions()
    } catch (error) {
      toast.error(serverError(error, "Failed to delete this copy"))
    }
  }

  function playAudio(url: string | undefined) {
    if (!url) return
    playingRef.current?.pause()
    const audio = new Audio(url)
    playingRef.current = audio
    void audio.play().catch(() => toast.error("Unable to play audio"))
  }

  return (
    <div className="space-y-8">
      <h1 className="text-3xl font-black">Voice Audio Review</h1>

      <Card>
        <CardHeader>
          <CardTitle>Submissions</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="mb-4 flex items-center gap-3">
            <Button
              type="button"
              variant={duplicatesOnly ? "default" : "outline"}
              aria-pressed={duplicatesOnly}
              onClick={() => setDuplicatesOnly((prev) => !prev)}
            >
              Recorded more than once
            </Button>
            <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as "all" | "pending" | "accepted" | "rejected")}>
              <SelectTrigger className="w-[220px]">
                <SelectValue placeholder="Filter status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="pending">Pending</SelectItem>
                <SelectItem value="accepted">Accepted</SelectItem>
                <SelectItem value="rejected">Rejected</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <DataTableControls
            search={search}
            onSearchChange={setSearch}
            page={page}
            limit={limit}
            onLimitChange={(value) => {
              setLimit(value)
              setPage(1)
            }}
            totalPages={totalPages}
            total={total}
            label="Search submissions"
            onPrev={() => setPage((prev) => Math.max(1, prev - 1))}
            onNext={() => setPage((prev) => Math.min(totalPages, prev + 1))}
          />

          <Table>
            <TableHeader className="bg-primary/5">
              <TableRow>
                <TableHead className="font-bold text-primary pl-8">Content</TableHead>
                <TableHead className="font-bold text-primary">Type</TableHead>
                <TableHead className="font-bold text-primary">Meaning</TableHead>
                <TableHead className="font-bold text-primary">Voice Artist</TableHead>
                <TableHead className="font-bold text-primary">Status</TableHead>
                <TableHead className="font-bold text-primary">Created</TableHead>
                <TableHead className="text-right font-bold text-primary pr-8">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={7}>Loading...</TableCell>
                </TableRow>
              ) : items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7}>No submissions found.</TableCell>
                </TableRow>
              ) : (
                items.map((submission) => (
                  <TableRow key={submission.id} className="group transition-colors hover:bg-secondary/30">
                    <TableCell className="pl-8 font-bold text-foreground">
                      <div>{submission.content?.text || "-"}</div>
                      {(submission.duplicateCount || 0) > 1 && (
                        <Badge variant="outline" className="mt-1 font-normal">
                          Recorded {submission.duplicateCount}×
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="capitalize">{submission.contentType}</TableCell>
                    <TableCell>{submission.content?.selectedTranslation || submission.content?.translations?.[0] || "-"}</TableCell>
                    <TableCell>{submission.voiceArtist?.email || "-"}</TableCell>
                    <TableCell>
                      <Badge className={reviewStatusBadgeClass(submission.status)}>
                        {submission.status}
                      </Badge>
                      {submission.status === "rejected" && submission.rejectionReason && (
                        <div className="mt-1 text-xs text-muted-foreground">{submission.rejectionReason}</div>
                      )}
                    </TableCell>
                    <TableCell>{new Date(submission.createdAt).toLocaleDateString()}</TableCell>
                    <TableCell className="pr-8 text-right space-x-2">
                      {submission.status !== "rejected" && (
                        <AudioVersionSwitch
                          submission={submission}
                          value={versionOf(submission)}
                          onChange={(version) => {
                            setVersionById((prev) => ({ ...prev, [submission.id]: version }))
                            playAudio(submissionAudioFor(submission, version)?.url)
                          }}
                        />
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => playAudio(submissionAudioFor(submission, versionOf(submission))?.url)}
                      >
                        Play
                      </Button>
                      {submission.status === "accepted" && (
                        <Button
                          size="sm"
                          disabled={versionOf(submission) === (submission.chosenVersion || "original")}
                          onClick={() => handleAccept(submission)}
                        >
                          Use {versionOf(submission)} in lesson
                        </Button>
                      )}
                      {submission.status === "accepted" && (
                        <Button
                          variant="destructive"
                          size="sm"
                          onClick={() => {
                            setRejectingId(submission.id)
                            setRejectReason("")
                          }}
                        >
                          Reject
                        </Button>
                      )}
                      {submission.status === "pending" && (
                        <>
                          <Button size="sm" onClick={() => handleAccept(submission)}>
                            Accept {versionOf(submission)}
                          </Button>
                          <Button
                            variant="destructive"
                            size="sm"
                            onClick={() => {
                              setRejectingId(submission.id)
                              setRejectReason("")
                            }}
                          >
                            Reject
                          </Button>
                        </>
                      )}
                      {canDeleteCopy(submission) && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-destructive"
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
        </CardContent>
      </Card>

      <Dialog open={Boolean(rejectingId)} onOpenChange={(open) => {
        if (!open) {
          setRejectingId(null)
          setRejectReason("")
        }
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject submission</DialogTitle>
            <DialogDescription>
              {items.find((item) => item.id === rejectingId)?.status === "accepted"
                ? "This recording is in the lesson. Rejecting it takes it out: the lesson uses another accepted recording of the same content if there is one, otherwise it has no audio until a new one is accepted."
                : "Provide feedback for the voice artist."}
            </DialogDescription>
          </DialogHeader>
          <Input
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Reason for rejection"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectingId(null)}>Cancel</Button>
            <Button variant="destructive" onClick={submitReject}>Reject</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
