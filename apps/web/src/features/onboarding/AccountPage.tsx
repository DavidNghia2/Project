import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Button, StaggerGroup, StaggerItem } from '../../design-system';
import { LanguageSelect, useTranslation } from '../../i18n';
import { useAuth } from '../auth';

export function AccountPage({ firstVisit = false }: { firstVisit?: boolean }) {
  const { user, signOut, refreshSession } = useAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();
  if (user?.company) return <Navigate to="/dashboard" replace />;
  const blocked = user?.accessStatus === 'inactive' || user?.accessStatus === 'suspended';
  return (
    <main className="min-h-screen min-h-dvh bg-slate-50 flex items-center justify-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
      <StaggerGroup as="section" preset="sections" className="w-full max-w-xl rounded-2xl bg-white border border-slate-200 p-5 sm:p-7 space-y-5 shadow-sm">
        <StaggerItem className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 min-w-0 flex-1 break-words">
            {blocked ? t('onboarding.account.unavailable') : firstVisit ? t('onboarding.account.nextStep') : t('onboarding.account.title')}
          </h1>
          <LanguageSelect id="account-language" className="shrink-0" />
        </StaggerItem>
        <StaggerItem>
          <p className="text-sm text-slate-600 break-all">{user?.email}</p>
        </StaggerItem>
        {blocked ? (
          <StaggerItem>
            <p className="text-slate-600">
              {user?.accessStatus === 'suspended' ? t('onboarding.account.suspended') : t('onboarding.account.inactive')}{' '}
              {t('onboarding.account.contactAdmin')}
            </p>
          </StaggerItem>
        ) : (
          <StaggerItem>
            <StaggerGroup preset="list" isolate className="space-y-4">
              <StaggerItem index={0}>
                <p className="text-slate-600">{t('onboarding.account.noCompany')}</p>
              </StaggerItem>
              <StaggerItem index={1}>
                <Link to="/onboarding/create-company" className="block rounded-xl border border-blue-200 bg-blue-50 p-4 font-semibold text-blue-800 hover:bg-blue-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2">{t('onboarding.account.createCompany')}</Link>
              </StaggerItem>
              <StaggerItem index={2} className="rounded-xl border border-slate-200 p-4">
                <h2 className="font-semibold text-slate-900">{t('onboarding.account.joinTitle')}</h2>
                <p className="text-sm text-slate-600 mt-1">{t('onboarding.account.joinDesc')}</p>
              </StaggerItem>
              {firstVisit && (
                <StaggerItem index={3}>
                  <Link to="/account" className="block text-center text-blue-700 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 rounded-sm py-2">{t('onboarding.account.decideLater')}</Link>
                </StaggerItem>
              )}
            </StaggerGroup>
          </StaggerItem>
        )}
        <StaggerItem className="flex flex-col sm:flex-row flex-wrap gap-3">
          <Button onClick={() => void refreshSession()} className="w-full sm:w-auto">{t('onboarding.account.refresh')}</Button>
          <Button variant="secondary" onClick={() => void signOut().then(() => navigate('/', { replace: true }))} className="w-full sm:w-auto">{t('auth.signOut')}</Button>
        </StaggerItem>
      </StaggerGroup>
    </main>
  );
}
