import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { I18nProvider } from '../../../i18n';
import { RolePreviewProvider, useRolePreview, type RoleCode } from '../../users-rbac';
import { AuthProvider } from '../AuthProvider';
import { MemberRoute } from '../MemberRoute';
import { ProtectedRoute } from '../ProtectedRoute';
import { LoginPage } from '../LoginPage';
import { invitationDestination } from '../invitationRedirect';
import { validateLoginFields, validateRegisterFields } from '../validators';
import {
  evaluatePasswordPolicy,
  sanitizeEmailRedirect,
  type AuthSession,
  type AuthUser,
  type IAuthService,
} from '../../../lib/auth';
import { AcceptInvitationPage } from '../../onboarding/AcceptInvitationPage';

const { rpcMock } = vi.hoisted(() => ({ rpcMock: vi.fn() }));

vi.mock('../../../lib/supabase', () => ({
  supabase: {
    rpc: rpcMock,
    auth: {
      getSession: vi.fn(),
      signInWithPassword: vi.fn(),
      signUp: vi.fn(),
      signOut: vi.fn(),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
    functions: { invoke: vi.fn() },
    from: vi.fn(),
  },
}));

function buildUser(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    id: 'user-1',
    email: 'member@example.com',
    fullName: 'Test Member',
    role: 'WAREHOUSE_STAFF',
    avatarInitials: 'TM',
    assignedWarehouses: ['WH-01'],
    company: { id: 'company-1', name: 'Acme Corp', slug: 'acme' },
    isOwner: false,
    profileStatus: 'active',
    accessStatus: 'ready',
    ...overrides,
  };
}

function buildSession(userOverrides: Partial<AuthUser> = {}, token = 'token-1'): AuthSession {
  return {
    provider: 'supabase',
    accessToken: token,
    expiresAt: Date.now() + 3_600_000,
    user: buildUser(userOverrides),
  };
}

function createStubAuthService(
  session: AuthSession | null,
  overrides: Partial<IAuthService> = {}
): IAuthService {
  return {
    provider: 'supabase',
    isMockMode: false,
    getSession: vi.fn(async () => session),
    signIn: vi.fn(async () => ({
      session: session ?? buildSession(),
      error: null,
    })),
    signUp: vi.fn(async () => ({
      user: session?.user ?? buildUser({ role: null, company: null, accessStatus: 'no-company' }),
      session: null,
      error: null,
    })),
    signOut: vi.fn(async () => {}),
    onAuthStateChange: vi.fn(() => () => {}),
    ...overrides,
  };
}

describe('Security Suite — Open Redirect & URL Sanitization', () => {
  it('blocks external, protocol-relative, javascript, non-invite, and empty-token URLs in invitationDestination', () => {
    const maliciousInputs = [
      null,
      '',
      'https://evil.com/accept-invitation?token=abc',
      'http://evil.com/accept-invitation?token=abc',
      '//evil.com/accept-invitation?token=abc',
      'javascript:alert(1)',
      '/dashboard',
      '/dashboard?token=abc',
      '/accept-invitation',
      '/accept-invitation?',
      '/accept-invitation?token=',
      '/accept-invitation?token=%20%20%20',
      '/accept-invitation?other=1',
    ];

    for (const candidate of maliciousInputs) {
      expect(invitationDestination(candidate)).toBeNull();
    }

    expect(invitationDestination('/accept-invitation?token=valid_tok_123')).toBe(
      '/accept-invitation?token=valid_tok_123'
    );
  });

  it('blocks cross-origin, non-invitation, and blank-token URLs in sanitizeEmailRedirect', () => {
    const origin = window.location.origin;
    expect(sanitizeEmailRedirect(undefined)).toBeUndefined();
    expect(sanitizeEmailRedirect('')).toBeUndefined();
    expect(sanitizeEmailRedirect('https://evil.com/accept-invitation?token=abc')).toBeUndefined();
    expect(sanitizeEmailRedirect('//evil.com/accept-invitation?token=abc')).toBeUndefined();
    expect(sanitizeEmailRedirect('javascript:alert(1)')).toBeUndefined();
    expect(sanitizeEmailRedirect(`${origin}/dashboard?token=abc`)).toBeUndefined();
    expect(sanitizeEmailRedirect(`${origin}/accept-invitation`)).toBeUndefined();
    expect(sanitizeEmailRedirect(`${origin}/accept-invitation?token=`)).toBeUndefined();
    expect(sanitizeEmailRedirect(`${origin}/accept-invitation?token=%20%20`)).toBeUndefined();

    expect(sanitizeEmailRedirect(`${origin}/accept-invitation?token=tok_valid`)).toBe(
      `${origin}/accept-invitation?token=tok_valid`
    );
    expect(sanitizeEmailRedirect('/accept-invitation?token=tok_valid')).toBe(
      `${origin}/accept-invitation?token=tok_valid`
    );
  });

  it('ignores malicious ?next= on LoginPage and navigates to safe /account in Supabase mode', async () => {
    const user = userEvent.setup();
    const service = createStubAuthService(null, {
      signIn: vi.fn(async () => ({
        session: buildSession({ role: null, company: null, accessStatus: 'no-company' }),
        error: null,
      })),
    });

    render(
      <I18nProvider>
        <RolePreviewProvider>
          <AuthProvider service={service}>
            <MemoryRouter initialEntries={['/login?next=https%3A%2F%2Fevil.com%2Fphish']}>
              <Routes>
                <Route path="/login" element={<LoginPage />} />
                <Route path="/account" element={<div>Safe Account Destination</div>} />
              </Routes>
            </MemoryRouter>
          </AuthProvider>
        </RolePreviewProvider>
      </I18nProvider>
    );

    await user.type(document.getElementById('login-input-email')!, 'user@example.com');
    await user.type(document.getElementById('login-input-password')!, 'Pass1234');
    await user.click(document.getElementById('btn-login-submit')!);

    expect(await screen.findByText('Safe Account Destination')).toBeInTheDocument();
  });
});

describe('Security Suite — Login & Register Validation and Prod Demo Isolation', () => {
  it('enforces password complexity boundaries and confirmation matching', () => {
    expect(evaluatePasswordPolicy('Pass123').isValid).toBe(false); // 7 chars
    expect(evaluatePasswordPolicy('pass1234').isValid).toBe(false); // no uppercase
    expect(evaluatePasswordPolicy('Password').isValid).toBe(false); // no number
    expect(evaluatePasswordPolicy('Pass1234').isValid).toBe(true);

    expect(
      validateRegisterFields({
        fullName: 'A',
        email: 'bad-email',
        password: 'weak',
        confirmPassword: 'other',
      })
    ).toEqual({
      fullName: 'auth.errors.fullNameMin',
      email: 'auth.errors.invalidEmail',
      password: 'auth.errors.weakPassword',
      confirmPassword: 'auth.errors.passwordMismatch',
    });

    expect(validateLoginFields('  USER@Example.COM  ', 'Pass1234')).toEqual({});
  });

  it('never renders DemoAccountsPanel in Supabase mode and guards against double-submit', async () => {
    const user = userEvent.setup();
    let resolveSignIn!: () => void;
    const signIn = vi.fn(
      () =>
        new Promise<{ session: AuthSession; error: null }>((resolve) => {
          resolveSignIn = () => resolve({ session: buildSession(), error: null });
        })
    );
    const service = createStubAuthService(null, { signIn });

    render(
      <I18nProvider>
        <RolePreviewProvider>
          <AuthProvider service={service}>
            <MemoryRouter initialEntries={['/login']}>
              <Routes>
                <Route path="/login" element={<LoginPage />} />
                <Route path="/account" element={<div>Account Home</div>} />
              </Routes>
            </MemoryRouter>
          </AuthProvider>
        </RolePreviewProvider>
      </I18nProvider>
    );

    expect(screen.queryByTestId('demo-accounts-panel')).not.toBeInTheDocument();
    expect(screen.queryByText('admin@demo.com')).not.toBeInTheDocument();

    await user.type(document.getElementById('login-input-email')!, 'staff@example.com');
    await user.type(document.getElementById('login-input-password')!, 'Pass1234');

    const submitBtn = document.getElementById('btn-login-submit') as HTMLButtonElement;
    await user.click(submitBtn);
    expect(submitBtn).toBeDisabled();
    fireEvent.click(submitBtn);
    expect(signIn).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveSignIn();
    });
    expect(await screen.findByText('Account Home')).toBeInTheDocument();
  });
});

describe('Security Suite — AcceptInvitationPage Hardening', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem('smart_inventory_language', 'en');
    window.history.replaceState({}, '', '/');
  });

  function renderAcceptPage(
    initialEntry: string,
    session: AuthSession,
    serviceOverrides: Partial<IAuthService> = {}
  ) {
    const service = createStubAuthService(session, serviceOverrides);
    return {
      service,
      ...render(
        <I18nProvider>
          <RolePreviewProvider>
            <AuthProvider service={service}>
              <MemoryRouter initialEntries={[initialEntry]}>
                <Routes>
                  <Route path="/accept-invitation" element={<AcceptInvitationPage />} />
                  <Route path="/dashboard" element={<div>Dashboard Ready</div>} />
                  <Route path="/login" element={<div>Login Switched</div>} />
                </Routes>
              </MemoryRouter>
            </AuthProvider>
          </RolePreviewProvider>
        </I18nProvider>
      ),
    };
  }

  it('disables acceptance and shows invalidLink when ?token= is missing', async () => {
    renderAcceptPage(
      '/accept-invitation',
      buildSession({ role: null, company: null, accessStatus: 'no-company' })
    );

    expect(await screen.findByRole('alert')).toHaveTextContent('The invitation link is invalid.');
    expect(screen.getByRole('button', { name: 'Accept invitation' })).toBeDisabled();
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it('pre-blocks users who already belong to a company or have inactive/suspended access', async () => {
    const { unmount } = renderAcceptPage(
      '/accept-invitation?token=tok_abc',
      buildSession({ role: 'WAREHOUSE_STAFF', company: { id: 'c1', name: 'Co', slug: 'co' }, accessStatus: 'ready' })
    );

    expect(await screen.findByRole('alert')).toHaveTextContent('Your account already belongs to a company.');
    expect(screen.getByRole('button', { name: 'Accept invitation' })).toBeDisabled();
    expect(rpcMock).not.toHaveBeenCalled();
    unmount();

    renderAcceptPage(
      '/accept-invitation?token=tok_abc',
      buildSession({ role: null, company: null, accessStatus: 'inactive', profileStatus: 'inactive' })
    );

    expect(await screen.findByRole('alert')).toHaveTextContent('Your account or membership is inactive.');
    expect(screen.getByRole('button', { name: 'Accept invitation' })).toBeDisabled();
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it('surfaces email-mismatch and expired-token errors safely from accept_invitation RPC', async () => {
    const user = userEvent.setup();
    rpcMock.mockResolvedValueOnce({
      error: { message: 'invitation email does not match the signed-in account' },
    });

    renderAcceptPage(
      '/accept-invitation?token=tok_email_mismatch',
      buildSession({ role: null, company: null, accessStatus: 'no-company' })
    );

    const acceptBtn = await screen.findByRole('button', { name: 'Accept invitation' });
    await waitFor(() => expect(acceptBtn).toBeEnabled());
    await user.click(acceptBtn);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your sign-in email does not match the invited email.'
    );

    rpcMock.mockResolvedValueOnce({
      error: { message: 'invitation is invalid or expired' },
    });
    await user.click(acceptBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent('The invitation link is invalid.');
  });

  it('strips ?token= from window.location via replaceState and redirects to /dashboard on valid accept', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/accept-invitation?token=secret_tok_999');
    const replaceSpy = vi.spyOn(window.history, 'replaceState');

    rpcMock.mockResolvedValueOnce({ error: null });
    const getSession = vi
      .fn()
      .mockResolvedValueOnce(buildSession({ role: null, company: null, accessStatus: 'no-company' }))
      .mockResolvedValueOnce(buildSession({ role: 'WAREHOUSE_STAFF', accessStatus: 'ready' }));

    renderAcceptPage(
      '/accept-invitation?token=secret_tok_999',
      buildSession({ role: null, company: null, accessStatus: 'no-company' }),
      { getSession }
    );

    const acceptBtn = await screen.findByRole('button', { name: 'Accept invitation' });
    await waitFor(() => expect(acceptBtn).toBeEnabled());

    expect(replaceSpy).toHaveBeenCalledWith(expect.anything(), '', '/accept-invitation');
    expect(window.location.search).toBe('');

    await user.click(acceptBtn);
    expect(rpcMock).toHaveBeenCalledWith('accept_invitation', { invitation_token: 'secret_tok_999' });
    expect(await screen.findByText('Dashboard Ready')).toBeInTheDocument();

    replaceSpy.mockRestore();
  });
});

describe('Security Suite — Fail-Closed RolePreviewProvider, Route Guards & Session Revocation', () => {
  beforeEach(() => {
    localStorage.setItem('smart_inventory_language', 'en');
  });

  it('defaults RolePreviewProvider to fail-closed VIEWER least-privilege capabilities', () => {
    const Probe: React.FC = () => {
      const { activeRole, capabilities } = useRolePreview();
      return (
        <div>
          <span data-testid="probe-role">{activeRole}</span>
          <span data-testid="probe-manage-users">{String(capabilities.canManageUsers)}</span>
          <span data-testid="probe-manage-settings">{String(capabilities.canManageSettings)}</span>
          <span data-testid="probe-stock-order">{String(capabilities.canCreateStockOrder)}</span>
          <span data-testid="probe-readonly">{String(capabilities.isReadOnly)}</span>
        </div>
      );
    };

    render(
      <RolePreviewProvider>
        <Probe />
      </RolePreviewProvider>
    );

    expect(screen.getByTestId('probe-role')).toHaveTextContent('VIEWER');
    expect(screen.getByTestId('probe-manage-users')).toHaveTextContent('false');
    expect(screen.getByTestId('probe-manage-settings')).toHaveTextContent('false');
    expect(screen.getByTestId('probe-stock-order')).toHaveTextContent('false');
    expect(screen.getByTestId('probe-readonly')).toHaveTextContent('true');
  });

  it.each([
    ['no-company', { accessStatus: 'no-company' as const, company: null, role: null }],
    ['inactive', { accessStatus: 'inactive' as const, company: { id: 'c1', name: 'Co', slug: 'co' }, role: 'ADMIN' as RoleCode }],
    ['suspended', { accessStatus: 'suspended' as const, company: { id: 'c1', name: 'Co', slug: 'co' }, role: 'ADMIN' as RoleCode }],
    ['null role', { accessStatus: 'ready' as const, company: { id: 'c1', name: 'Co', slug: 'co' }, role: null }],
  ])('MemberRoute blocks %s users and redirects to /account', async (_label, overrides) => {
    const service = createStubAuthService(buildSession(overrides));

    render(
      <I18nProvider>
        <RolePreviewProvider>
          <AuthProvider service={service}>
            <MemoryRouter initialEntries={['/dashboard']}>
              <Routes>
                <Route path="/account" element={<div>Account Gate</div>} />
                <Route element={<ProtectedRoute />}>
                  <Route element={<MemberRoute />}>
                    <Route path="/dashboard" element={<div>Protected Workspace</div>} />
                  </Route>
                </Route>
              </Routes>
            </MemoryRouter>
          </AuthProvider>
        </RolePreviewProvider>
      </I18nProvider>
    );

    expect(await screen.findByText('Account Gate')).toBeInTheDocument();
    expect(screen.queryByText('Protected Workspace')).not.toBeInTheDocument();
  });

  it.each<[RoleCode, string, boolean]>([
    ['VIEWER', '/dashboard', true],
    ['VIEWER', '/stock-in', false],
    ['VIEWER', '/users', false],
    ['VIEWER', '/settings', false],
    ['WAREHOUSE_STAFF', '/stock-in', true],
    ['WAREHOUSE_STAFF', '/users', false],
    ['WAREHOUSE_STAFF', '/settings', false],
    ['WAREHOUSE_MANAGER', '/stock-in', true],
    ['WAREHOUSE_MANAGER', '/users', false],
    ['WAREHOUSE_MANAGER', '/settings', false],
    ['ADMIN', '/stock-in', true],
    ['ADMIN', '/users', true],
    ['ADMIN', '/settings', true],
  ])('ProtectedRoute enforces RBAC matrix for %s on %s (allowed=%s)', async (role, path, allowed) => {
    const service = createStubAuthService(buildSession({ role, accessStatus: 'ready' }));

    render(
      <I18nProvider>
        <RolePreviewProvider>
          <AuthProvider service={service}>
            <MemoryRouter initialEntries={[path]}>
              <Routes>
                <Route element={<ProtectedRoute />}>
                  <Route path="/dashboard" element={<div>ALLOWED_CONTENT</div>} />
                </Route>
                <Route element={<ProtectedRoute allowedRoles={['ADMIN', 'WAREHOUSE_MANAGER', 'WAREHOUSE_STAFF']} />}>
                  <Route path="/stock-in" element={<div>ALLOWED_CONTENT</div>} />
                </Route>
                <Route element={<ProtectedRoute allowedRoles={['ADMIN']} />}>
                  <Route path="/users" element={<div>ALLOWED_CONTENT</div>} />
                  <Route path="/settings" element={<div>ALLOWED_CONTENT</div>} />
                </Route>
              </Routes>
            </MemoryRouter>
          </AuthProvider>
        </RolePreviewProvider>
      </I18nProvider>
    );

    if (allowed) {
      expect(await screen.findByText('ALLOWED_CONTENT')).toBeInTheDocument();
    } else {
      expect(await screen.findByRole('heading', { name: 'Access Restricted' })).toBeInTheDocument();
      expect(screen.queryByText('ALLOWED_CONTENT')).not.toBeInTheDocument();
    }
  });

  it('evicts an open tab and resets role to VIEWER when visibilitychange detects deactivated membership', async () => {
    const activeSession = buildSession({ role: 'ADMIN', accessStatus: 'ready' }, 'tok-active');
    const revokedSession = buildSession(
      { role: null, company: null, accessStatus: 'inactive' },
      'tok-active'
    );
    const getSession = vi
      .fn()
      .mockResolvedValueOnce(activeSession)
      .mockResolvedValueOnce(revokedSession);
    const service = createStubAuthService(activeSession, { getSession });

    const RoleIndicator: React.FC = () => {
      const { activeRole } = useRolePreview();
      return <span data-testid="live-role">{activeRole}</span>;
    };

    render(
      <I18nProvider>
        <RolePreviewProvider>
          <AuthProvider service={service}>
            <RoleIndicator />
            <MemoryRouter initialEntries={['/dashboard']}>
              <Routes>
                <Route path="/account" element={<div>Account Deactivated Gate</div>} />
                <Route element={<ProtectedRoute />}>
                  <Route element={<MemberRoute />}>
                    <Route path="/dashboard" element={<div>Active Workspace</div>} />
                  </Route>
                </Route>
              </Routes>
            </MemoryRouter>
          </AuthProvider>
        </RolePreviewProvider>
      </I18nProvider>
    );

    expect(await screen.findByText('Active Workspace')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('live-role')).toHaveTextContent('ADMIN'));

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(await screen.findByText('Account Deactivated Gate')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('live-role')).toHaveTextContent('VIEWER'));
  });
});
