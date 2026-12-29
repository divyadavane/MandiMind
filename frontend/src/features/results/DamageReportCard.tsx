import {
  AlertTriangle,
  CheckCircle2,
  CloudRainWind,
  FileWarning,
  PhoneCall,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DamageReport } from '../../types/mandimind';
import { ListenButton } from '../../components/ListenButton';
import { StatusPill } from '../../components/StatusPill';

interface DamageReportCardProps {
  report: DamageReport;
  onReview: (report: DamageReport) => void;
}

const EVENT_LABEL_KEY: Record<DamageReport['weatherEvent'], string> = {
  hail: 'damage.eventHail',
  cloudburst: 'damage.eventCloudburst',
  flooding: 'damage.eventFlooding',
};

export function DamageReportCard({ report, onReview }: DamageReportCardProps) {
  const { t } = useTranslation();

  const eventLabel = t(EVENT_LABEL_KEY[report.weatherEvent]);
  const spokenText = `${t('damage.cardTitle')}. ${eventLabel}. ${t('damage.deadlineTitle')}. ${t('damage.deadlineBody')}`;

  return (
    <section className="rounded-2xl border-2 border-sun-700 bg-white p-4 shadow-sm space-y-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2">
          <CloudRainWind
            className="mt-0.5 h-6 w-6 shrink-0 text-sun-700"
            aria-hidden="true"
          />
          <div>
            <h2 className="text-base font-extrabold text-soil-900">
              {t('damage.cardTitle')}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-extrabold text-red-900">
                <FileWarning className="h-3.5 w-3.5" aria-hidden="true" />
                {t('damage.notSubmittedBadge')}
              </span>
              <StatusPill status={report.status} />
            </div>
          </div>
        </div>
        <ListenButton text={spokenText} compact />
      </div>

      {/* Mandatory 72-hour & 14447 helpline notice */}
      <div
        role="note"
        className="rounded-xl border-2 border-sun-600 bg-sun-50 p-3 space-y-1"
      >
        <div className="flex items-center gap-1.5 text-sm font-extrabold text-sun-700">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t('damage.deadlineTitle')}</span>
        </div>
        <p className="text-xs font-semibold leading-relaxed text-soil-900">
          {t('damage.deadlineBody')}
        </p>
      </div>

      {report.photoDataUrl && (
        <img
          src={report.photoDataUrl}
          alt={eventLabel}
          className="h-36 w-full rounded-xl border border-soil-200 object-cover"
        />
      )}

      <dl className="grid grid-cols-2 gap-2.5 rounded-xl bg-soil-50 p-3 text-xs">
        <div>
          <dt className="font-bold text-soil-900/70">{t('damage.fieldEvent')}</dt>
          <dd className="mt-0.5 text-sm font-extrabold text-soil-900">
            {eventLabel}
          </dd>
        </div>
        <div>
          <dt className="font-bold text-soil-900/70">{t('damage.fieldCrop')}</dt>
          <dd className="mt-0.5 text-sm font-extrabold text-soil-900">
            {t(`cropPicker.${report.crop}`)} · {report.quantityQuintals}{' '}
            {t('cropPicker.quintalsUnit')}
          </dd>
        </div>
        <div>
          <dt className="font-bold text-soil-900/70">{t('damage.fieldVillage')}</dt>
          <dd className="mt-0.5 text-sm font-extrabold text-soil-900">
            {report.village}, {report.district}
          </dd>
        </div>
        <div>
          <dt className="font-bold text-soil-900/70">{t('damage.fieldArea')}</dt>
          <dd className="mt-0.5 text-sm font-extrabold text-soil-900">
            {report.landAreaAcres}
          </dd>
        </div>
        <div>
          <dt className="font-bold text-soil-900/70">{t('damage.fieldDate')}</dt>
          <dd className="mt-0.5 font-extrabold text-soil-900">
            {report.incidentDate}
          </dd>
        </div>
        <div>
          <dt className="font-bold text-soil-900/70">{t('damage.fieldRef')}</dt>
          <dd className="mt-0.5 font-mono font-bold text-soil-900">
            {report.referenceHash}
          </dd>
        </div>
      </dl>

      <div className="grid grid-cols-1 gap-2">
        <button
          type="button"
          onClick={() => onReview(report)}
          className="touch-target flex w-full items-center justify-center gap-2 rounded-xl bg-leaf-700 px-4 py-3 text-sm font-extrabold text-white hover:bg-leaf-800"
        >
          <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          <span>{t('damage.reviewButton')}</span>
        </button>

        <a
          href="tel:14447"
          className="touch-target flex w-full items-center justify-center gap-2 rounded-xl border-2 border-sun-700 bg-sun-50 px-4 py-3 text-sm font-extrabold text-sun-700 hover:bg-sun-100"
        >
          <PhoneCall className="h-5 w-5" aria-hidden="true" />
          <span>{t('damage.callHelpline')}</span>
        </a>
      </div>
    </section>
  );
}
