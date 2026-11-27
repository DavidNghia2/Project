import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { I18nProvider, formatCurrency, formatNumber } from '../../../i18n';
import { formatCurrencyVND } from '../workflow';
import { StockInPage } from '../../../pages/StockInPage';
import { StockOutPage } from '../../../pages/StockOutPage';
import { INITIAL_STOCK_IN_ORDERS, INITIAL_STOCK_OUT_ORDERS } from '../mockData';
import { RolePreviewProvider } from '../../users-rbac';
import { AuthProvider } from '../../auth';
import { RegisterPage } from '../../auth/RegisterPage';
import {
  InviteMemberModal,
  ToggleStatusConfirmModal,
} from '../../users-rbac/components/MemberModals';
import { MotionRoot } from '../../../design-system';
import type { IAuthService, SignUpCredentials } from '../../../lib/auth';

describe('Code Review Remediation — Formatting, ?orderId URL Sync, Signup Redirect & Member Modals', () => {
  it('formats numbers and VND currency according to the active UI locale', () => {
    expect(formatNumber(1420, 'en')).toBe('1,420');
    expect(formatNumber(1420, 'vi')).toBe('1.420');
    expect(formatNumber(1420, 'zh-CN')).toBe('1,420');

    expect(formatCurrency(1250000, 'en', 'VND')).toBe('1,250,000 ₫');
    expect(formatCurrencyVND(1250000, 'vi')).toBe('1.250.000 ₫');
    expect(formatCurrencyVND(1250000, 'en')).toBe('1,250,000 ₫');
    expect(formatCurrencyVND(1250000, 'zh-CN')).toBe('1,250,000 ₫');
  });

  it('hydrates StockInPage detail modal from ?orderId=... URL param and clears it on close', async () => {
    const targetOrder = INITIAL_STOCK_IN_ORDERS[0];
    const user = userEvent.setup();

    render(
      <I18nProvider>
        <MotionRoot>
          <RolePreviewProvider>
            <MemoryRouter initialEntries={[`/stock-in?orderId=${targetOrder.id}`]}>
              <Routes>
                <Route path="/stock-in" element={<StockInPage />} />
              </Routes>
            </MemoryRouter>
          </RolePreviewProvider>
        </MotionRoot>
      </I18nProvider>
    );

    // Detail dialog opens automatically from URL on mount
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(targetOrder.code);

    // Closing dialog clears the modal cleanly
    await user.click(screen.getByRole('button', { name: /close dialog/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('hydrates StockOutPage detail modal from ?orderId=... URL param', async () => {
    const targetOrder = INITIAL_STOCK_OUT_ORDERS[0];

    render(
      <I18nProvider>
        <MotionRoot>
          <RolePreviewProvider>
            <MemoryRouter initialEntries={[`/stock-out?orderId=${targetOrder.id}`]}>
              <Routes>
                <Route path="/stock-out" element={<StockOutPage />} />
              </Routes>
            </MemoryRouter>
          </RolePreviewProvider>
        </MotionRoot>
      </I18nProvider>
    );

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(targetOrder.code);
  });

  it('passes validated emailRedirectTo when signing up from an invitation link', async () => {
    const user = userEvent.setup();
    const captured: SignUpCredentials[] = [];
    const service: IAuthService = {
      provider: 'supabase',
      isMockMode: false,
      getSession: async () => null,
      onAuthStateChange: () => () => {},
      signIn: vi.fn(),
      signOut: vi.fn(),
      signUp: vi.fn(async (creds) => {
        captured.push(creds);
        return {
          user: {
            id: 'u1',
            email: creds.email,
            fullName: creds.fullName,
            role: null,
            avatarInitials: 'TU',
            assignedWarehouses: [],
            company: null,
            isOwner: false,
            profileStatus: 'active' as const,
          },
          session: null,
          error: null,
        };
      }),
    };

    const next = encodeURIComponent('/accept-invitation?token=abc123');
    render(
      <I18nProvider>
        <MotionRoot>
          <RolePreviewProvider>
            <AuthProvider service={service}>
              <MemoryRouter initialEntries={[`/register?next=${next}`]}>
                <Routes>
                  <Route path="/register" element={<RegisterPage />} />
                  <Route path="/login" element={<div>Login Dest</div>} />
                </Routes>
              </MemoryRouter>
            </AuthProvider>
          </RolePreviewProvider>
        </MotionRoot>
      </I18nProvider>
    );

    await user.type(document.getElementById('register-input-fullname')!, 'Test User');
    await user.type(document.getElementById('register-input-email')!, 'invitee@example.com');
    await user.type(document.getElementById('register-input-password')!, 'StrongPass2026');
    await user.type(document.getElementById('register-input-confirm-password')!, 'StrongPass2026');
    await user.click(document.getElementById('btn-register-submit')!);

    expect(await screen.findByText('Login Dest')).toBeInTheDocument();
    expect(captured).toHaveLength(1);
    expect(captured[0].emailRedirectTo).toContain('/accept-invitation?token=abc123');
  });

  it('shows localized copy/warehouse labels, warns on empty warehouses, and supports selecting warehouses on reactivation', async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();

    const { rerender } = render(
      <I18nProvider>
        <MotionRoot>
          <MemoryRouter>
            <InviteMemberModal
              open
              onClose={vi.fn()}
              inviteEmail="staff@example.com"
              onInviteEmailChange={vi.fn()}
              inviteRole="WAREHOUSE_STAFF"
              onInviteRoleChange={vi.fn()}
              inviteWarehouseIds={[]}
              onToggleWarehouse={vi.fn()}
              inviteLink={null}
              inviteError="members.warehouseRequired"
              copiedLink={false}
              onCopyLink={vi.fn()}
              isInviting={false}
              onSubmit={vi.fn()}
              warehouses={[]}
              roleOptions={[{ value: 'WAREHOUSE_STAFF', label: 'Staff' }]}
            />
          </MemoryRouter>
        </MotionRoot>
      </I18nProvider>
    );

    // Form state: warns on empty warehouses with link to /warehouses and displays inline error inside popup
    expect(screen.getByText(/no active warehouses yet/i)).toBeInTheDocument();
    expect(screen.getByText(/assign at least one warehouse/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /go to warehouses/i })).toHaveAttribute(
      'href',
      '/warehouses'
    );

    // Success state: displays success alert, localized Copy button (zero Vietnamese), Invite another, and Done
    rerender(
      <I18nProvider>
        <MotionRoot>
          <MemoryRouter>
            <InviteMemberModal
              open
              onClose={vi.fn()}
              inviteEmail="staff@example.com"
              onInviteEmailChange={vi.fn()}
              inviteRole="WAREHOUSE_STAFF"
              onInviteRoleChange={vi.fn()}
              inviteWarehouseIds={['wh-1']}
              onToggleWarehouse={vi.fn()}
              inviteLink="https://app.example/accept-invitation?token=xyz"
              inviteSuccessKey="members.created"
              onResetForAnother={vi.fn()}
              copiedLink={false}
              onCopyLink={vi.fn()}
              isInviting={false}
              onSubmit={vi.fn()}
              warehouses={[{ id: 'wh-1', code: 'WH-01', name: 'Main Warehouse' }]}
              roleOptions={[{ value: 'WAREHOUSE_STAFF', label: 'Staff' }]}
            />
          </MemoryRouter>
        </MotionRoot>
      </I18nProvider>
    );

    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Invite another' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
    expect(screen.queryByText(/Sao chép/i)).not.toBeInTheDocument();

    // Reactivating a legacy inactive non-Admin member with empty warehouse_ids allows selecting a warehouse
    rerender(
      <I18nProvider>
        <MotionRoot>
          <MemoryRouter>
            <ToggleStatusConfirmModal
              member={{
                user_id: 'u-inactive',
                full_name: 'Legacy Staff',
                email: 'legacy@example.com',
                role_code: 'WAREHOUSE_STAFF',
                membership_status: 'inactive',
                is_owner: false,
                warehouse_ids: [],
                warehouse_codes: [],
              }}
              warehouses={[{ id: 'wh-1', code: 'WH-01', name: 'Main Warehouse' }]}
              reactivateWarehouseIds={['wh-1']}
              onToggleReactivateWarehouse={onToggle}
              reactivateError={null}
              isUpdating={false}
              onClose={vi.fn()}
              onConfirm={vi.fn()}
            />
          </MemoryRouter>
        </MotionRoot>
      </I18nProvider>
    );

    expect(screen.getByText('1 warehouses selected')).toBeInTheDocument();
    const checkbox = screen.getByRole('checkbox');
    expect(checkbox).toBeChecked();
    await user.click(checkbox);
    expect(onToggle).toHaveBeenCalledWith('wh-1');
  });
});
