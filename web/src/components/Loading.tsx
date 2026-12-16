import { t } from "../i18n";
/** Placeholder shown while the first /api/state response is on its way. */
export function Loading({ label = t("common.loading") }: { label?: string }) {
  return <div className="loading" role="status"><span className="spin" aria-hidden="true" /> {label}</div>;
}
