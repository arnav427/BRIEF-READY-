import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  FileCheck2,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { PROJECT_TYPE_LABELS, type PublicReviewSnapshot } from '../engine';
import { BrandMark } from './BrandMark';
import { Badge, Button, Card, Input, StatCard } from './ui';

interface PublicClientReviewViewProps {
  token: string;
}

export const PublicClientReviewView: React.FC<PublicClientReviewViewProps> = ({ token }) => {
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [review, setReview] = useState<PublicReviewSnapshot | null>(null);

  const [clientName, setClientName] = useState('');
  const [feedback, setFeedback] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const loadReview = async () => {
      setLoading(true);
      setErrorMessage(null);
      try {
        const res = await fetch(`/api/client-review/${encodeURIComponent(token)}`);
        const data = (await res.json()) as {
          ok?: boolean;
          review?: PublicReviewSnapshot;
          message?: string;
        };
        if (!active) return;
        if (!res.ok || !data.ok || !data.review) {
          setErrorMessage(data.message || 'This client review link is invalid or no longer active.');
          setReview(null);
        } else {
          setReview(data.review);
        }
      } catch {
        if (active) {
          setErrorMessage('Unable to load this scope review right now. Please try again.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadReview();
    return () => {
      active = false;
    };
  }, [token]);

  const handleRespond = async (decision: 'approved' | 'changes_requested') => {
    if (!clientName.trim()) {
      setSubmitError('Please enter your name before submitting.');
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch(`/api/client-review/${encodeURIComponent(token)}/respond`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision,
          clientName: clientName.trim(),
          feedback: feedback.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        review?: PublicReviewSnapshot;
        message?: string;
      };
      if (!res.ok || !data.ok || !data.review) {
        setSubmitError(data.message || 'Could not submit your response.');
      } else {
        setReview(data.review);
      }
    } catch {
      setSubmitError('Network error while submitting your response.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F8FD] text-[#10243A] py-8 px-4">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Top Brand Bar */}
        <header className="p-5 rounded-2xl bg-[#071A33] text-white flex flex-wrap items-center justify-between gap-4 border border-[#1E3A5F] shadow-md">
          <div className="flex items-center gap-3">
            <BrandMark className="w-9 h-9 shrink-0" />
            <div>
              <div className="text-sm font-bold tracking-tight">BriefReady</div>
              <div className="text-[11px] text-[#06B6D4]">Clarity Before Commitment.</div>
            </div>
          </div>
          <div className="inline-flex items-center gap-1.5 text-xs text-slate-300">
            <Lock className="w-3.5 h-3.5 text-[#06B6D4]" />
            <span>Read-Only Client Sign-off Portal</span>
          </div>
        </header>

        {loading && (
          <Card className="p-10 text-center text-sm text-[#64748B]">
            Loading verified scope snapshot...
          </Card>
        )}

        {!loading && errorMessage && (
          <Card className="p-8 border-rose-200 text-center space-y-3">
            <ShieldAlert className="w-10 h-10 text-rose-600 mx-auto" />
            <h1 className="text-lg font-bold text-[#10243A]">Review Link Unavailable</h1>
            <p className="text-sm text-[#64748B] max-w-md mx-auto">{errorMessage}</p>
          </Card>
        )}

        {!loading && review && (
          <>
            {/* Overview & Status Banner */}
            <Card className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-[#2563EB] tabular-nums">
                    {PROJECT_TYPE_LABELS[review.projectType]} · Snapshot v{review.version} · For{' '}
                    {review.recipientLabel}
                  </div>
                  <h1 className="text-2xl font-bold text-[#0B2545]">{review.projectTitle}</h1>
                </div>

                <div className="text-right space-y-1">
                  <Badge
                    tone={
                      review.status === 'approved'
                        ? 'success'
                        : review.status === 'changes_requested'
                          ? 'warning'
                          : 'info'
                    }
                    icon={
                      review.status === 'approved'
                        ? CheckCircle2
                        : review.status === 'changes_requested'
                          ? AlertTriangle
                          : ShieldCheck
                    }
                  >
                    <span className="capitalize">{review.status.replace(/_/g, ' ')}</span>
                  </Badge>
                  <div className="text-[11px] text-[#64748B] tabular-nums">
                    Expires {new Date(review.expiresAt).toLocaleDateString()}
                  </div>
                </div>
              </div>

              <p className="text-sm text-[#10243A] leading-relaxed bg-[#F5F8FD] p-4 rounded-xl border border-[#E2E8F0]">
                {review.scopeSummary}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <StatCard
                  label="Clarity Score"
                  value={review.clarityScore !== null ? `${review.clarityScore}%` : 'Unscored'}
                  tone="brand"
                />
                <StatCard
                  label="Verified Deliverables"
                  value={review.deliverables.length}
                  tone="default"
                />
                <StatCard
                  label="Confirmed Requirements"
                  value={review.confirmedRequirements.length}
                  tone="success"
                />
              </div>
            </Card>

            {/* Deliverables & Verified Scope Items */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <Card className="space-y-3">
                <h2 className="text-sm font-bold text-[#0B2545] flex items-center gap-2">
                  <FileCheck2 className="w-4 h-4 text-[#2563EB]" />
                  <span>Confirmed Deliverables ({review.deliverables.length})</span>
                </h2>
                {review.deliverables.length === 0 ? (
                  <p className="text-xs text-[#64748B]">To be confirmed</p>
                ) : (
                  <ul className="space-y-2 text-xs">
                    {review.deliverables.map((d) => (
                      <li
                        key={d.id}
                        className="p-2.5 rounded-lg bg-[#F5F8FD] border border-[#E2E8F0]"
                      >
                        {d.text}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              <Card className="space-y-3">
                <h2 className="text-sm font-bold text-[#0B2545] flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-[#06B6D4]" />
                  <span>Timeline &amp; Acceptance Criteria</span>
                </h2>
                <div className="space-y-2 text-xs">
                  {review.timelineMilestones.length === 0 ? (
                    <p className="text-[#64748B]">Timeline: To be confirmed</p>
                  ) : (
                    review.timelineMilestones.map((m, i) => (
                      <div
                        key={i}
                        className="p-2.5 rounded-lg bg-[#F5F8FD] border border-[#E2E8F0]"
                      >
                        <div className="font-semibold">{m.label}</div>
                        <div className="text-[#64748B]">{m.dateLabel}</div>
                      </div>
                    ))
                  )}
                  <div className="pt-2 border-t border-[#E2E8F0]">
                    <div className="font-semibold text-[#0B2545] mb-1">Acceptance Criteria</div>
                    <ul className="space-y-1 list-disc list-inside text-[#64748B]">
                      {review.acceptanceCriteria.map((ac) => (
                        <li key={ac.id}>{ac.text}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </Card>
            </div>

            {/* Verified Requirements with Quotes */}
            <Card className="space-y-3">
              <h2 className="text-sm font-bold text-[#0B2545]">
                Verified Requirements &amp; Client Evidence ({review.confirmedRequirements.length})
              </h2>
              <div className="space-y-2">
                {review.confirmedRequirements.map((req) => (
                  <div
                    key={req.id}
                    className="p-3 rounded-xl bg-[#F5F8FD] border border-[#E2E8F0] text-xs space-y-1"
                  >
                    <div className="font-semibold text-[#10243A]">{req.description}</div>
                    {req.quote && (
                      <div dir="auto" className="italic text-[#64748B]">
                        Source quote: “{req.quote}”
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </Card>

            {/* Client Decision Box */}
            <Card className="space-y-4">
              <div className="text-[11px] text-[#64748B] bg-[#F5F8FD] p-3 rounded-xl border border-[#E2E8F0]">
                {review.disclaimer}
              </div>

              {review.status !== 'awaiting_client_review' ? (
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1 text-xs">
                  <div className="font-bold text-emerald-900">
                    Decision recorded: {review.status.replace(/_/g, ' ').toUpperCase()}
                  </div>
                  <div className="text-emerald-800">
                    Submitted by {review.clientName || 'Client'}
                    {review.respondedAt
                      ? ` on ${new Date(review.respondedAt).toLocaleString()}`
                      : ''}
                  </div>
                  {review.clientFeedback && (
                    <p className="text-emerald-900 pt-1">Feedback: “{review.clientFeedback}”</p>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <h2 className="text-sm font-bold text-[#0B2545]">Confirm Your Scope Decision</h2>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-[#10243A]">Your Full Name *</span>
                      <Input
                        type="text"
                        required
                        maxLength={120}
                        value={clientName}
                        onChange={(e) => setClientName(e.target.value)}
                        placeholder="Enter your name"
                        className="bg-white text-xs"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-[#10243A]">
                        Notes or Requested Changes (optional)
                      </span>
                      <Input
                        type="text"
                        maxLength={2000}
                        value={feedback}
                        onChange={(e) => setFeedback(e.target.value)}
                        placeholder="Add clarifications or change requests..."
                        className="bg-white text-xs"
                      />
                    </label>
                  </div>

                  {submitError && (
                    <p className="text-xs font-medium text-rose-600">{submitError}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <Button
                      variant="primary"
                      size="md"
                      leadingIcon={CheckCircle2}
                      disabled={submitting}
                      onClick={() => void handleRespond('approved')}
                      className="bg-emerald-600 from-emerald-600 to-emerald-600 hover:bg-emerald-700"
                    >
                      {submitting ? 'Submitting...' : 'Approve Scope'}
                    </Button>
                    <Button
                      variant="outline"
                      size="md"
                      leadingIcon={AlertTriangle}
                      disabled={submitting}
                      onClick={() => void handleRespond('changes_requested')}
                      className="border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                    >
                      Request Changes
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          </>
        )}

        <footer className="text-center text-xs text-[#64748B] pt-2 pb-6">
          BriefReady | Clarity Before Commitment.
        </footer>
      </div>
    </div>
  );
};
