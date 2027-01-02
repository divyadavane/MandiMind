import { useEffect, useState } from 'react';
import {
  ArrowRight,
  CloudRainWind,
  HeartPulse,
  History,
  Send,
  TrendingUp,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '../../store/useAppStore';
import { StatusPill } from '../../components/StatusPill';
import { DamageReportCard } from '../results/DamageReportCard';
import { ApprovalSheet } from '../approval/ApprovalSheet';
import { ProgressCheckModal } from './ProgressCheckModal';
import { RecoveryCaseModal } from '../recovery/RecoveryCaseModal';
import { API_BASE_URL } from '../../lib/api';
import {
  getRecoveryStatusMeta,
  listRecoveryCases,
  type RecoveryCase,
} from '../../lib/recoveryApi';
import type { AnalysisSession, DamageReport } from '../../types/mandimind';
import type { StartPipelinePayload } from '../capture/HomeScreen';

interface HistoryScreenProps {
  onRunQueuedSession: (payload: StartPipelinePayload) => void;
}

export function HistoryScreen({ onRunQueuedSession }: HistoryScreenProps) {
  const { t } = useTranslation();
  const sessions = useAppStore((s) => s.sessions);
  const damageReports = useAppStore((s) => s.damageReports);
  const offlineMode = useAppStore((s) => s.offlineMode);
  const openSessionResult = useAppStore((s) => s.openSessionResult);
  const updateDamageReport = useAppStore((s) => s.updateDamageReport);
  const openDamageModal = useAppStore((s) => s.openDamageModal);

  const [reviewingReport, setReviewingReport] = useState<DamageReport | null>(
    null,
  );
  const [progressSession, setProgressSession] =
    useState<AnalysisSession | null>(null);
  const [recoveryCases, setRecoveryCases] = useState<RecoveryCase[]>([]);
  const [openRecoveryCase, setOpenRecoveryCase] = useState<RecoveryCase | null>(
    null,
  );

  useEffect(() => {
    let cancelled = false;
    void listRecoveryCases(API_BASE_URL)
      .then((res) => {
        if (!cancelled) setRecoveryCases(res.cases);
      })
      .catch(() => {
        // Offline or backend unavailable — keep History screen working cleanly
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="space-y-5">
      {/* Active Crop Recovery Plans */}
      {recoveryCases.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-soil-900">
            <HeartPulse className="h-5 w-5 text-leaf-700" aria-hidden="true" />
            {t('recovery.historySectionTitle')}
          </h2>
          <div className="space-y-2">
            {recoveryCases.map((rc) => {
              const meta = getRecoveryStatusMeta(rc.status);
              return (
                <button
                  key={rc.case_id}
                  type="button"
                  onClick={() => setOpenRecoveryCase(rc)}
                  className="card-sunlight flex w-full items-center justify-between gap-3 p-3.5 text-left hover:bg-leaf-50/40"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="truncate text-sm font-extrabold text-soil-900">
                      {t(`cropPicker.${rc.crop}`)} · {rc.disease_text}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-extrabold ${meta.badgeClass}`}
                      >
                        {t(meta.labelKey)}
                      </span>
                      {rc.next_check_date && (
                        <span className="text-[11px] font-semibold text-soil-900/70">
                          {t('recovery.nextCheckLabel')}: {rc.next_check_date}
                        </span>
                      )}
                    </div>
                  </div>
                  <ArrowRight className="h-5 w-5 shrink-0 text-leaf-700" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Weather Damage Reports (only created via "Report weather damage") */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-white drop-shadow-sm">
            <CloudRainWind
              className="h-5 w-5 text-[#E08A3C]"
              aria-hidden="true"
            />
            {t('history.damageReportsTitle')}
          </h2>
          <button
            type="button"
            onClick={openDamageModal}
            className="min-h-[44px] rounded-xl border border-white/30 bg-[#C86D2D] px-3 py-1.5 text-xs font-extrabold text-white shadow-sm hover:bg-[#9E4F1B]"
          >
            + {t('home.weatherDamageCtaButton')}
          </button>
        </div>

        {damageReports.length > 0 && (
          <div className="space-y-3">
            {damageReports.map((report) => (
              <DamageReportCard
                key={report.id}
                report={report}
                onReview={(r) => setReviewingReport(r)}
                onAttachPhoto={(id, dataUrl) =>
                  updateDamageReport(id, { photoDataUrl: dataUrl })
                }
              />
            ))}
          </div>
        )}
      </section>

      {/* Past Crop Checks */}
      <section className="space-y-3">
        <h2 className="flex items-center gap-2 text-base font-extrabold text-white drop-shadow-sm">
          <History className="h-5 w-5 text-[#F6D399]" aria-hidden="true" />
          {t('history.title')}
        </h2>

        {sessions.length === 0 ? (
          <div className="card-sunlight p-5 text-center text-sm font-semibold text-soil-900/70">
            {t('history.empty')}
          </div>
        ) : (
          <div className="space-y-2.5">
            {sessions.map((item) => (
              <div
                key={item.id}
                className="card-sunlight p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    {item.photoDataUrl && !item.photoDataUrl.startsWith('data:image/svg+xml') && (
                      <img
                        src={item.photoDataUrl}
                        alt={t(`cropPicker.${item.crop}`)}
                        className="h-14 w-14 shrink-0 rounded-xl border border-soil-200 object-cover"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="truncate text-sm font-extrabold text-soil-900">
                        {t(`cropPicker.${item.crop}`)} · {item.quantityQuintals}{' '}
                        {t('cropPicker.quintalsUnit')}
                      </div>
                      {item.diagnosis && (
                        <div className="truncate text-xs font-semibold text-soil-900/75">
                          {item.diagnosis.diseaseText ??
                            (item.diagnosis.diseaseKey
                              ? t(item.diagnosis.diseaseKey)
                              : '')}
                        </div>
                      )}
                      <div className="mt-1">
                        <StatusPill
                          status={
                            item.status === 'analyzing'
                              ? 'queued'
                              : item.status === 'error'
                                ? 'retake_needed'
                                : item.status
                          }
                        />
                      </div>
                    </div>
                  </div>

                  {item.status === 'completed' && (
                    <button
                      type="button"
                      onClick={() => openSessionResult(item.id)}
                      aria-label={t('history.openResult')}
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 border-leaf-700 bg-leaf-50 text-leaf-800 hover:bg-leaf-100"
                    >
                      <ArrowRight className="h-5 w-5" aria-hidden="true" />
                    </button>
                  )}

                  {item.status === 'queued' && !offlineMode && (
                    <button
                      type="button"
                      onClick={() =>
                        onRunQueuedSession({
                          session: {
                            ...item,
                            status: 'analyzing',
                            traceEvents: [],
                          },
                        })
                      }
                      className="touch-target inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-sun-600 px-3 py-2 text-xs font-extrabold text-white"
                    >
                      <Send className="h-4 w-4" aria-hidden="true" />
                      <span>{t('home.queuedBannerAction')}</span>
                    </button>
                  )}
                </div>

                {item.status === 'completed' && (
                  <button
                    type="button"
                    onClick={() => setProgressSession(item)}
                    className="touch-target flex w-full items-center justify-center gap-2 rounded-xl border-2 border-leaf-700/60 bg-leaf-50/70 px-3 py-2.5 text-sm font-extrabold text-leaf-800 hover:bg-leaf-100"
                  >
                    <TrendingUp className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t('progress.checkProgressButton')}</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <ApprovalSheet
        report={reviewingReport}
        onClose={() => setReviewingReport(null)}
        onSave={(id, patch) => {
          updateDamageReport(id, patch);
          setReviewingReport((prev) =>
            prev && prev.id === id ? { ...prev, ...patch } : prev,
          );
        }}
      />

      <ProgressCheckModal
        session={progressSession}
        onClose={() => setProgressSession(null)}
      />

      <RecoveryCaseModal
        recoveryCase={openRecoveryCase}
        onCaseUpdated={(updated) => {
          setOpenRecoveryCase(updated);
          setRecoveryCases((prev) =>
            prev.map((c) => (c.case_id === updated.case_id ? updated : c)),
          );
        }}
        onCaseDeleted={(deletedId) => {
          setOpenRecoveryCase(null);
          setRecoveryCases((prev) =>
            prev.filter((c) => c.case_id !== deletedId),
          );
        }}
        onClose={() => setOpenRecoveryCase(null)}
      />
    </div>
  );
}
