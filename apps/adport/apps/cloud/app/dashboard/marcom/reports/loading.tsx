'use client';

import { useLocale } from '@/lib/i18n/vi';
import { RouteLoading } from '@/components/route-loading';

export default function Loading() {
  const { t } = useLocale();
  return <RouteLoading title={t('nav.reports')} label={t('common.loading')} layout="list" />;
}
