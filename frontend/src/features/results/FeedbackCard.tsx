import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  MessageSquareHeart,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { CropType, FeedbackReason } from '../../types/mandimind';
import { submitSessionFeedback } from '../../lib/api';
import { useAppStore } from '../../store/useAppStore';

const MAX_COMMENT_LENGTH = 300;

const REASONS: { id: FeedbackReason; labelKey: string }[] = [
  { id: 'wrong_disease', labelKey: 'feedback.reasonWrongDisease' },
  { id: 'wrong_price', labelKey: 'feedback.reasonWrongPrice' },
  { id: 'hard_to_understand', labelKey: 'feedback.reasonHardToUnderstand' },
  { id: 'other', labelKey: 'feedback.reasonOther' },
];

interface FeedbackCardProps {
  sessionId: string;
  crop: CropType;
}

export function FeedbackCard({ sessionId, crop }: FeedbackCardProps) {
  const { t } = useTranslation();
  const savedFeedback = useAppStore((s) => s.feedbackBySession[sessionId]);
  const recordSessionFeedback = useAppStore((s) => s.recordSessionFeedback);

  const [showNoForm, setShowNoForm] = useState(false);
  const [selectedReason, setSelectedReason] = useState<FeedbackReason | null>(
    null,
  );
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (savedFeedback) {
    return (
      <section className="card-frosted p-4">
        <div className="flex items-center gap-2 text-sm font-extrabold text-[#F6D399]">
          <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>{t('feedback.thankYou')}</span>
        </div>
      </section>
    );
  }

  const sendFeedback = async (
    helpful: boolean,
    reason?: FeedbackReason,
    note?: string,
  ) => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await submitSessionFeedback({
        sessionId,
        crop,
        helpful,
        reason,
        comment: note,
      });
      recordSessionFeedback({
        sessionId,
        crop,
        helpful,
        reason,
        savedAt: res.saved_at,
      });
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : '';
      setErrorMsg(detail ? `${t('feedback.saveError')} (${detail})` : t('feedback.saveError'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleYes = () => {
    setShowNoForm(false);
    void sendFeedback(true);
  };

  const handleNoSubmit = () => {
    if (!selectedReason) {
      setErrorMsg(t('feedback.selectReasonError'));
      return;
    }
    void sendFeedback(false, selectedReason, comment);
  };

  return (
    <section className="card-frosted p-4 sm:p-5 space-y-3">
      <div className="flex items-center gap-2">
        <MessageSquareHeart
          className="h-5 w-5 shrink-0 text-[#E08A3C]"
          aria-hidden="true"
        />
        <h2 className="text-base font-extrabold text-white">
          {t('feedback.title')}
        </h2>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          disabled={submitting}
          onClick={handleYes}
          className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl border border-white/30 bg-[#163F28] px-4 py-2.5 text-sm font-extrabold text-white hover:bg-[#0F2D1C] disabled:opacity-60"
        >
          {submitting && !showNoForm ? (
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          ) : (
            <ThumbsUp className="h-5 w-5 shrink-0" aria-hidden="true" />
          )}
          <span>{t('feedback.yesButton')}</span>
        </button>

        <button
          type="button"
          disabled={submitting}
          onClick={() => {
            setShowNoForm(true);
            setErrorMsg(null);
          }}
          aria-expanded={showNoForm}
          className={`flex min-h-[52px] items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-extrabold transition-colors disabled:opacity-60 ${
            showNoForm
              ? 'border-white/40 bg-[#C86D2D] text-white'
              : 'border-white/25 bg-white/15 text-white hover:bg-white/25'
          }`}
        >
          <ThumbsDown className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>{t('feedback.noButton')}</span>
        </button>
      </div>

      {showNoForm && (
        <div className="space-y-3 rounded-xl border border-white/35 bg-[#F7F5EE] p-3 text-[#1C241E]">
          <div className="text-xs font-extrabold text-soil-900">
            {t('feedback.reasonPrompt')}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {REASONS.map((r) => {
              const active = selectedReason === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    setSelectedReason(r.id);
                    setErrorMsg(null);
                  }}
                  aria-pressed={active}
                  className={`touch-target rounded-xl border-2 px-3 py-2 text-left text-xs font-extrabold transition-colors ${
                    active
                      ? 'border-leaf-700 bg-leaf-700 text-white'
                      : 'border-soil-200 bg-white text-soil-900 hover:bg-soil-100'
                  }`}
                >
                  {t(r.labelKey)}
                </button>
              );
            })}
          </div>

          <div className="space-y-1">
            <label
              htmlFor={`fb-comment-${sessionId}`}
              className="block text-xs font-bold text-soil-900/80"
            >
              {t('feedback.commentLabel')}
            </label>
            <textarea
              id={`fb-comment-${sessionId}`}
              rows={2}
              maxLength={MAX_COMMENT_LENGTH}
              value={comment}
              onChange={(e) => setComment(e.target.value.slice(0, MAX_COMMENT_LENGTH))}
              placeholder={t('feedback.commentPlaceholder')}
              className="w-full rounded-xl border-2 border-soil-200 bg-white p-2.5 text-sm font-medium text-soil-900 focus:border-leaf-700 focus:outline-none"
            />
            <div className="text-right text-[11px] font-semibold text-soil-900/60">
              {comment.length}/{MAX_COMMENT_LENGTH}
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={handleNoSubmit}
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-leaf-700 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-leaf-800 disabled:opacity-60"
          >
            {submitting && (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            )}
            <span>{t('feedback.submitButton')}</span>
          </button>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border-2 border-red-700/40 bg-red-50 p-3 text-xs font-bold text-red-900"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      <p className="text-[11px] font-semibold text-white/70">
        {t('feedback.privacyNote')}
      </p>
    </section>
  );
}
