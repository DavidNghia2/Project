import React, { useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Button, StaggerGroup, StaggerItem } from '../../design-system';
import { LanguageSelect, useTranslation } from '../../i18n';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../auth';

export const AcceptInvitationPage: React.FC = () => {
  const { refreshSession, user, signOut } = useAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [token] = useState(() => params.get('token')?.trim() ?? '');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!token || typeof window === 'undefined') return;
    if (window.location.search.includes('token=')) {
      window.history.replaceState(window.history.state, '', '/accept-invitation');
    }
  }, [token]);

  const isAccountInactive = user?.accessStatus === 'inactive' || user?.profileStatus === 'inactive';
  const isCompanySuspended = user?.accessStatus === 'suspended';
  const alreadyMember = Boolean(user?.company);
  const canAccept = Boolean(token) && !isAccountInactive && !isCompanySuspended && !alreadyMember;

  const preBlockErrorKey = isAccountInactive
    ? 'onboarding.account.inactive'
    : isCompanySuspended
    ? 'onboarding.account.suspended'
    : alreadyMember
    ? 'onboarding.errors.alreadyMember'
    : !token
    ? 'onboarding.invitation.invalidLink'
    : null;

  const displayedError = error ? t(error) : preBlockErrorKey ? t(preBlockErrorKey) : null;

  const accept = async () => {
    if (!canAccept) return;
    setLoading(true);
    setError(null);
    const { error: acceptError } = await supabase.rpc('accept_invitation', { invitation_token: token });
    if (acceptError) {
      const invitationErrors: Record<string, string> = {
        'invitation is invalid or expired': 'onboarding.invitation.invalidLink',
        'invitation email does not match the signed-in account': 'onboarding.errors.invitationEmail',
        'user already belongs to a company': 'onboarding.errors.alreadyMember',
        'active profile required': 'onboarding.account.inactive',
      };
      setError(invitationErrors[acceptError.message] ?? 'onboarding.errors.acceptFailed');
      setLoading(false);
      return;
    }
    try {
      await refreshSession();
      navigate('/dashboard', { replace: true });
    } catch {
      setError('onboarding.invitation.refreshError');
    } finally {
      setLoading(false);
    }
  };

  const switchAccountDestination = token
    ? `/login?next=${encodeURIComponent(`/accept-invitation?token=${token}`)}`
    : '/login';

  return (
    <main className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <StaggerGroup as="section" preset="sections" className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-7 space-y-5 shadow-sm text-center">
        <StaggerItem className="flex justify-end"><LanguageSelect id="invitation-language" /></StaggerItem>
        <StaggerItem className="space-y-3">
          <CheckCircle2 className="w-10 h-10 text-blue-600 mx-auto" />
          <div><h1 className="text-xl font-bold text-slate-900">{t('onboarding.invitation.title')}</h1><p className="text-sm text-slate-600 mt-2">{t('onboarding.invitation.description')}</p></div>
        </StaggerItem>
        {displayedError && <Alert variant="error" message={displayedError} />}
        <StaggerItem className="space-y-4">
          <Button fullWidth onClick={() => void accept()} loading={loading} disabled={!canAccept}>{t('onboarding.invitation.accept')}</Button>
          <p className="text-sm text-slate-600">{t('onboarding.invitation.signedInAs', { email: user?.email || '' })}</p>
          <Button variant="secondary" fullWidth onClick={() => void signOut().then(() => navigate(switchAccountDestination, { replace: true }))}>{t('onboarding.invitation.switchAccount')}</Button>
        </StaggerItem>
      </StaggerGroup>
    </main>
  );
};
