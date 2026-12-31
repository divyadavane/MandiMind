import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Loader2,
  Play,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { API_BASE_URL } from '../../lib/api';
import {
  addFarmWatchDemoFollowup,
  deleteAllFarmWatchData,
  deleteFarmWatchDemoFollowup,
  fetchFarmWatchState,
  getDecisionLabelKey,
  getDecisionMakerLabelKey,
  runFarmWatchNow,
  saveFarmWatchSettings,
  type FarmWatchState,
} from '../../lib/farmWatchApi';
import { useAppStore } from '../../store/useAppStore';
import { ListenButton } from '../../components/ListenButton';
import type { Language } from '../../types/mandimind';

interface FarmWatchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onInboxCountChange?: (count: number) => void;
}

function getBrowserGps(): Promise<{ lat: number; lon: number } | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: false, timeout: 3500, maximumAge: 60_000 },
    );
  });
}

export function FarmWatchModal({
  isOpen,
  onClose,
  onInboxCountChange,
}: FarmWatchModalProps) {
  const { t, i18n } = useTranslation();
  const profile = useAppStore((s) => s.profile);
  const selectedCrop = useAppStore((s) => s.selectedCrop);
  const consent = useAppStore((s) => s.consent);

  const [state, setState] = useState<FarmWatchState | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showLogs, setShowLogs] = useState(true);

  const rawLang = (i18n.language || 'mr').slice(0, 2);
  const activeLang: Language =
    rawLang === 'hi' ? 'hi' : rawLang === 'en' ? 'en' : 'mr';

  const loadState = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchFarmWatchState(API_BASE_URL);
      setState(data);
      onInboxCountChange?.(data.inbox.length);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('farmWatch.loadError'));
    } finally {
      setLoading(false);
    }
  }, [onInboxCountChange, t]);

  useEffect(() => {
    if (isOpen) {
      void loadState();
    }
  }, [isOpen, loadState]);

  if (!isOpen) return null;

  const handleToggleEnabled = async () => {
    if (!state) return;
    setBusy(true);
    setError(null);
    try {
      const nextEnabled = !state.settings.enabled;
      const gps =
        nextEnabled && consent.location ? await getBrowserGps() : null;
      const updated = await saveFarmWatchSettings(API_BASE_URL, {
        enabled: nextEnabled,
        language: activeLang,
        crop: selectedCrop,
        village: profile.village,
        district: profile.district,
        location_consented: Boolean(consent.location && gps),
        lat: gps?.lat ?? null,
        lon: gps?.lon ?? null,
      });
      setState(updated);
      onInboxCountChange?.(updated.inbox.length);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('farmWatch.saveError'));
    } finally {
      setBusy(false);
    }
  };

  const handleRunNow = async () => {
    if (!state) return;
    setBusy(true);
    setError(null);
    try {
      // Sync latest selected language/crop/location before running
      const gps = consent.location ? await getBrowserGps() : null;
      await saveFarmWatchSettings(API_BASE_URL, {
        enabled: true,
        language: activeLang,
        crop: selectedCrop,
        village: profile.village,
        district: profile.district,
        location_consented: Boolean(consent.location && gps),
        lat: gps?.lat ?? state.settings.lat ?? null,
        lon: gps?.lon ?? state.settings.lon ?? null,
      });
      const updated = await runFarmWatchNow(API_BASE_URL);
      setState(updated);
      onInboxCountChange?.(updated.inbox.length);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('farmWatch.runError'));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleDemoFollowup = async () => {
    if (!state) return;
    setBusy(true);
    setError(null);
    try {
      const updated = state.has_demo_followup
        ? await deleteFarmWatchDemoFollowup(API_BASE_URL)
        : await addFarmWatchDemoFollowup(API_BASE_URL);
      setState(updated);
      onInboxCountChange?.(updated.inbox.length);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('farmWatch.saveError'));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAll = async () => {
    setBusy(true);
    setError(null);
    try {
      await deleteAllFarmWatchData(API_BASE_URL);
      const fresh = await fetchFarmWatchState(API_BASE_URL);
      setState(fresh);
      onInboxCountChange?.(0);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('farmWatch.deleteError'));
    } finally {
      setBusy(false);
    }
  };

  const handleApproveDraftWhatsApp = (draftText: string) => {
    const url = `https://wa.me/?text=${encodeURIComponent(draftText)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="farm-watch-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-soil-900/60 p-0 sm:items-center sm:p-4"
    >
      <div className="max-h-[92vh] w-full max-w-[440px] overflow-y-auto rounded-t-3xl bg-white p-4 shadow-xl sm:rounded-3xl space-y-4">
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="h-5 w-5 shrink-0 text-leaf-700" aria-hidden="true" />
            <div>
              <h2
                id="farm-watch-title"
                className="text-base font-extrabold text-soil-900"
              >
                {t('farmWatch.title')}
              </h2>
              <p className="text-xs font-semibold text-soil-900/70">
                {t('farmWatch.subtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 border-soil-200 bg-soil-50 text-soil-900 hover:bg-soil-100"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border-2 border-red-700 bg-red-50 p-3 text-xs font-bold text-red-900"
          >
            {error}
          </div>
        )}

        {loading && !state ? (
          <div className="flex items-center justify-center py-8 text-leaf-700">
            <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
          </div>
        ) : (
          state && (
            <>
              {/* Opt-in control & Run now */}
              <section className="rounded-2xl border-2 border-leaf-700/40 bg-leaf-50 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-extrabold text-soil-900">
                      {t('farmWatch.optInLabel')}
                    </div>
                    <p className="text-xs font-semibold text-soil-900/75">
                      {state.settings.enabled
                        ? t('farmWatch.statusOn')
                        : t('farmWatch.statusOff')}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={state.settings.enabled}
                    disabled={busy}
                    onClick={handleToggleEnabled}
                    className={`min-h-[48px] min-w-[84px] rounded-xl px-4 text-sm font-extrabold transition-colors ${
                      state.settings.enabled
                        ? 'bg-leaf-700 text-white'
                        : 'border-2 border-soil-300 bg-white text-soil-900'
                    }`}
                  >
                    {state.settings.enabled ? t('farmWatch.on') : t('farmWatch.off')}
                  </button>
                </div>

                <p className="rounded-lg bg-white/80 p-2 text-[11px] font-semibold text-soil-900/80 border border-leaf-700/20">
                  {t('farmWatch.rainRulePrefix')}: {state.rain_warning_rule}
                </p>

                <div className="grid grid-cols-1 gap-2">
                  <button
                    type="button"
                    onClick={handleRunNow}
                    disabled={busy || !state.settings.enabled}
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-leaf-700 px-4 py-2.5 text-sm font-extrabold text-white shadow-sm hover:bg-leaf-800 disabled:opacity-50"
                  >
                    {busy ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Play className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>{t('farmWatch.runNowButton')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleDemoFollowup}
                    disabled={busy}
                    className={`touch-target flex w-full items-center justify-center gap-2 rounded-xl border-2 px-3 py-2 text-xs font-extrabold ${
                      state.has_demo_followup
                        ? 'border-sun-700 bg-sun-50 text-sun-700'
                        : 'border-soil-300 bg-white text-soil-900'
                    }`}
                  >
                    {state.has_demo_followup
                      ? t('farmWatch.deleteDemoFollowup')
                      : t('farmWatch.addDemoFollowup')}
                  </button>
                </div>
              </section>

              {/* In-App Inbox */}
              <section className="space-y-2.5">
                <h3 className="text-sm font-extrabold text-soil-900">
                  {t('farmWatch.inboxTitle')} ({state.inbox.length})
                </h3>

                {state.inbox.length === 0 ? (
                  <div className="rounded-xl border border-soil-200 bg-soil-50 p-4 text-center text-xs font-semibold text-soil-900/75">
                    {t('farmWatch.inboxEmpty')}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {state.inbox.map((msg) => (
                      <article
                        key={msg.id}
                        className="rounded-2xl border-2 border-soil-200 bg-white p-3.5 space-y-2 shadow-sm"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="space-y-1">
                            {msg.is_demo_data && (
                              <span className="inline-block rounded-full border border-sun-700/40 bg-sun-100 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-sun-700">
                                {t('farmWatch.demoDataBadge')}
                              </span>
                            )}
                            <h4 className="text-sm font-extrabold text-soil-900">
                              {msg.title}
                            </h4>
                          </div>
                          <ListenButton
                            text={`${msg.title}. ${msg.body}`}
                            compact
                          />
                        </div>

                        <p className="text-xs font-semibold leading-relaxed text-soil-900/90">
                          {msg.body}
                        </p>

                        <div className="rounded-lg bg-soil-50 p-2 text-[11px] space-y-0.5 text-soil-900/80">
                          <div>
                            <span className="font-extrabold">
                              {t('farmWatch.reasonLabel')}:
                            </span>{' '}
                            {msg.reason}
                          </div>
                          <div>
                            <span className="font-extrabold">
                              {t('farmWatch.sourceLabel')}:
                            </span>{' '}
                            {msg.data_source}
                          </div>
                          <div>
                            <span className="font-extrabold">
                              {t('farmWatch.timeLabel')}:
                            </span>{' '}
                            {new Date(msg.created_at).toLocaleString()}
                          </div>
                        </div>

                        {msg.draft_message && (
                          <div className="rounded-xl border border-leaf-700/40 bg-leaf-50/70 p-2.5 space-y-2">
                            <div className="text-[11px] font-extrabold text-leaf-800">
                              {t('farmWatch.draftTitle')}
                            </div>
                            <p className="text-xs font-medium text-soil-900">
                              {msg.draft_message}
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                handleApproveDraftWhatsApp(msg.draft_message!)
                              }
                              className="touch-target flex w-full items-center justify-center gap-1.5 rounded-xl bg-leaf-700 px-3 py-2 text-xs font-extrabold text-white hover:bg-leaf-800"
                            >
                              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{t('farmWatch.approveDraftButton')}</span>
                            </button>
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </section>

              {/* Real Tool & Decision Run Log */}
              {state.run_logs.length > 0 && (
                <section className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setShowLogs((v) => !v)}
                    className="touch-target flex w-full items-center justify-between rounded-xl border-2 border-soil-200 bg-soil-50 px-3 py-2 text-xs font-extrabold text-soil-900"
                  >
                    <span>
                      {t('farmWatch.runLogTitle')} ({state.run_logs.length})
                    </span>
                    {showLogs ? (
                      <ChevronUp className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>

                  {showLogs && (
                    <div className="space-y-2">
                      {state.run_logs.slice(0, 5).map((run) => (
                        <div
                          key={run.run_id}
                          className="rounded-xl border border-soil-200 bg-soil-50 p-3 text-xs space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                                run.decision === 'could_not_check'
                                  ? 'bg-red-100 text-red-900'
                                  : run.decision === 'alerted'
                                    ? 'bg-leaf-100 text-leaf-800'
                                    : 'bg-soil-200 text-soil-900'
                              }`}
                            >
                              {run.decision === 'could_not_check' ? (
                                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                              ) : (
                                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                              )}
                              {t(getDecisionLabelKey(run.decision))}
                            </span>
                            <span className="rounded bg-white px-2 py-0.5 text-[10px] font-bold text-soil-900 border border-soil-200">
                              {t('farmWatch.decidedBy')}:{' '}
                              {t(getDecisionMakerLabelKey(run.decision_maker))}
                            </span>
                          </div>

                          <p className="text-[11px] font-semibold text-soil-900/85">
                            {run.decision_reason}
                          </p>

                          <ul className="space-y-1">
                            {run.tool_calls.map((tc, i) => (
                              <li
                                key={`${run.run_id}-${i}`}
                                className="rounded-lg bg-white p-2 border border-soil-200 text-[11px]"
                              >
                                <div className="flex items-center justify-between gap-1 font-bold">
                                  <span className="font-mono text-soil-900">
                                    {tc.tool}
                                  </span>
                                  <span className="inline-flex items-center gap-1 text-soil-900/70">
                                    <span
                                      className={
                                        tc.status === 'ok'
                                          ? 'text-leaf-700'
                                          : 'text-sun-700'
                                      }
                                    >
                                      {tc.status}
                                    </span>
                                    {tc.latency_ms > 0 && (
                                      <>
                                        <Clock className="h-3 w-3" aria-hidden="true" />
                                        {tc.latency_ms} ms
                                      </>
                                    )}
                                  </span>
                                </div>
                                <div className="mt-0.5 text-soil-900/75">
                                  {tc.summary}
                                </div>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* Delete all Farm Watch data */}
              <button
                type="button"
                onClick={handleDeleteAll}
                disabled={busy}
                className="touch-target flex w-full items-center justify-center gap-2 rounded-xl border-2 border-red-700/60 bg-red-50 px-4 py-2.5 text-xs font-extrabold text-red-900 hover:bg-red-100"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>{t('farmWatch.deleteAllButton')}</span>
              </button>
            </>
          )
        )}
      </div>
    </div>
  );
}
