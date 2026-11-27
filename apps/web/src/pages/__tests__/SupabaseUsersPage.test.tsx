import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nProvider } from '../../i18n';
import { SupabaseUsersPage } from '../UsersPage';

const { rpc, invoke, order } = vi.hoisted(() => ({ rpc: vi.fn(), invoke: vi.fn(), order: vi.fn() }));

vi.mock('../../lib/supabase', () => ({
  supabase: {
    rpc,
    functions: { invoke },
    from: () => ({ select: () => ({ eq: () => ({ order }) }) }),
  },
}));

const mockAuth = vi.hoisted(() => ({
  user: { id: 'admin-1', role: 'ADMIN', company: { name: 'Demo Company' }, isOwner: true } as {
    id: string;
    role: string;
    company: { name: string };
    isOwner: boolean;
  },
  useAuth: () => ({
    user: mockAuth.user,
    isMockMode: false,
  }),
}));

vi.mock('../../features/auth', () => mockAuth);
vi.mock('../../features/auth/useAuth', () => mockAuth);

const member = {
  membership_id: 'membership-1',
  user_id: 'member-1',
  full_name: 'Warehouse Staff',
  email: 'staff@example.com',
  role_code: 'WAREHOUSE_STAFF',
  membership_status: 'active',
  is_owner: false,
  warehouse_ids: ['warehouse-1'],
  warehouse_codes: ['WH-01'],
};

function renderPage() {
  return render(<I18nProvider><SupabaseUsersPage /></I18nProvider>);
}

describe('SupabaseUsersPage role changes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.user = { id: 'admin-1', role: 'ADMIN', company: { name: 'Demo Company' }, isOwner: true };
    localStorage.setItem('smart_inventory_language', 'vi');
    rpc.mockResolvedValue({ data: [member], error: null });
    order.mockResolvedValue({ data: [{ id: 'warehouse-1', code: 'WH-01', name: 'Main Warehouse' }], error: null });
    invoke.mockResolvedValue({ data: { ok: true }, error: null });
  });

  it.each([
    ['en', 'Members and permissions', 'Create invitation', 'Role for staff@example.com', 'Edit permissions'],
    ['zh-CN', '成员与权限', '创建邀请', 'staff@example.com 的角色', '修改权限'],
  ])('localizes the Supabase member screen in %s', async (language, heading, invite, role, editBtn) => {
    localStorage.setItem('smart_inventory_language', language);
    renderPage();
    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: invite })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: editBtn }));
    expect(screen.getByLabelText(role)).toHaveValue('WAREHOUSE_STAFF');
  });

  it('requires exact email confirmation and removes the selected membership via the overflow menu', async () => {
    const user = userEvent.setup();
    renderPage();
    const removeLabel = 'Xóa vĩnh viễn khỏi công ty';
    await user.click(await screen.findByRole('button', { name: `Thao tác khác cho ${member.email}` }));
    await user.click(await screen.findByRole('menuitem', { name: removeLabel }));
    const dialog = within(screen.getByRole('dialog'));
    const confirm = dialog.getByRole('button', { name: removeLabel });
    const email = dialog.getByLabelText('Nhập lại địa chỉ email của thành viên');
    await user.type(email, 'wrong@example.com');
    expect(confirm).toBeDisabled();
    expect(invoke).not.toHaveBeenCalled();
    await user.clear(email);
    await user.type(email, member.email);
    rpc.mockResolvedValue({ data: [], error: null });
    await user.click(confirm);
    expect(invoke).toHaveBeenCalledWith('admin-users', {
      body: { action: 'remove-member', userId: member.user_id, membershipId: member.membership_id, requestId: expect.any(String) },
    });
    expect(await screen.findByText('Đã xóa thành viên khỏi công ty.')).toBeInTheDocument();
  });

  it('keeps an Admin promotion as a draft until it is confirmed', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Sửa quyền' }));
    const roleSelect = await screen.findByLabelText('Vai trò staff@example.com');

    await user.selectOptions(roleSelect, 'ADMIN');
    expect(invoke).not.toHaveBeenCalled();
    expect(screen.getByText('Cảnh báo quyền Admin')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Cấp quyền Admin')).toBeInTheDocument();
    expect(invoke).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Xác nhận lưu thay đổi' }));
    expect(invoke).toHaveBeenCalledWith('admin-users', {
      body: {
        action: 'update',
        userId: 'member-1',
        roleCode: 'ADMIN',
        status: 'active',
        warehouseIds: [],
      },
    });
  });

  it('blocks saving a non-Admin role without a warehouse', async () => {
    const user = userEvent.setup();
    rpc.mockResolvedValueOnce({ data: [{ ...member, warehouse_ids: [], warehouse_codes: [] }], error: null });
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Sửa quyền' }));
    const roleSelect = await screen.findByLabelText('Vai trò staff@example.com');

    await user.selectOptions(roleSelect, 'VIEWER');
    await user.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Cần gán ít nhất một kho');
    expect(invoke).not.toHaveBeenCalled();
  });

  it('opens confirmation modal before deactivating member via the overflow menu', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: `Thao tác khác cho ${member.email}` }));
    await user.click(await screen.findByRole('menuitem', { name: 'Vô hiệu hóa' }));

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Xác nhận vô hiệu hóa thành viên')).toBeInTheDocument();
    expect(invoke).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Xác nhận vô hiệu hóa' }));
    expect(invoke).toHaveBeenCalledWith('admin-users', {
      body: {
        action: 'update',
        userId: 'member-1',
        roleCode: 'WAREHOUSE_STAFF',
        status: 'inactive',
        warehouseIds: ['warehouse-1'],
      },
    });
  });

  it('shows invite validation errors, server errors, and success feedback inside the invite popup (never behind it)', async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Tạo lời mời' }));
    const dialog = screen.getByRole('dialog');

    // Submit with valid email but no warehouse selected -> error shows INSIDE modal
    await user.type(within(dialog).getByPlaceholderText('member@example.com'), 'newstaff@example.com');
    await user.click(within(dialog).getByRole('button', { name: 'Tạo lời mời' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Cần gán ít nhất một kho');
    expect(screen.getAllByRole('alert')).toHaveLength(1);

    // Select warehouse and simulate server error -> error stays INSIDE modal
    await user.click(within(dialog).getByRole('checkbox'));
    invoke.mockResolvedValueOnce({ data: null, error: { message: 'boom' } });
    await user.click(within(dialog).getByRole('button', { name: 'Tạo lời mời' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Không thực hiện được thao tác');
    expect(screen.getAllByRole('alert')).toHaveLength(1);

    // Retry and succeed -> success alert + link + Done/Invite another stay INSIDE modal, zero leaked background alert
    invoke.mockResolvedValueOnce({
      data: { invitationUrl: 'http://localhost:5173/accept-invitation?token=abc', emailSent: false },
      error: null,
    });
    await user.click(within(dialog).getByRole('button', { name: 'Tạo lời mời' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Lời mời đã tạo');
    expect(within(dialog).getByDisplayValue('http://localhost:5173/accept-invitation?token=abc')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Mời thêm' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Xong' })).toBeInTheDocument();
    expect(screen.getAllByRole('alert')).toHaveLength(1);

    // Close modal -> background page stays clean (no stale "copy link below" banner)
    await user.click(within(dialog).getByRole('button', { name: 'Xong' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText(/Lời mời đã tạo/i)).not.toBeInTheDocument();
  });

  it('blocks non-owner Admin from editing, deactivating, or removing Owner and peer Admins while allowing Staff management', async () => {
    const user = userEvent.setup();
    mockAuth.user = { id: 'admin-2', role: 'ADMIN', company: { name: 'Demo Company' }, isOwner: false };

    const ownerRow = {
      membership_id: 'm-owner',
      user_id: 'owner-1',
      full_name: 'Company Owner',
      email: 'owner@example.com',
      role_code: 'ADMIN',
      membership_status: 'active',
      is_owner: true,
      warehouse_ids: [],
      warehouse_codes: [],
    };
    const peerAdminRow = {
      membership_id: 'm-admin-3',
      user_id: 'admin-3',
      full_name: 'Peer Admin',
      email: 'peer-admin@example.com',
      role_code: 'ADMIN',
      membership_status: 'active',
      is_owner: false,
      warehouse_ids: [],
      warehouse_codes: [],
    };
    const selfAdminRow = {
      membership_id: 'm-admin-2',
      user_id: 'admin-2',
      full_name: 'Current Non-Owner Admin',
      email: 'admin2@example.com',
      role_code: 'ADMIN',
      membership_status: 'active',
      is_owner: false,
      warehouse_ids: [],
      warehouse_codes: [],
    };

    rpc.mockResolvedValue({ data: [ownerRow, peerAdminRow, selfAdminRow, member], error: null });
    renderPage();

    expect(await screen.findByText('owner@example.com')).toBeInTheDocument();

    // Owner row: Edit and More Actions are both disabled for non-owner Admin
    expect(document.getElementById('btn-edit-role-owner-1')).toBeDisabled();
    expect(document.getElementById('btn-member-actions-owner-1')).toBeDisabled();

    // Peer Admin row: Edit and More Actions are both disabled for non-owner Admin
    expect(document.getElementById('btn-edit-role-admin-3')).toBeDisabled();
    expect(document.getElementById('btn-member-actions-admin-3')).toBeDisabled();

    // Staff row: non-owner Admin can still edit (including promoting to ADMIN) and open overflow menu
    expect(document.getElementById('btn-edit-role-member-1')).toBeEnabled();
    await user.click(document.getElementById('btn-member-actions-member-1')!);
    expect(await screen.findByRole('menuitem', { name: 'Vô hiệu hóa' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Xóa vĩnh viễn khỏi công ty' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Chuyển quyền sở hữu' })).not.toBeInTheDocument();
  });

  it('shows Transfer ownership only for active peer Admins when signed in as Owner, and maps duplicate-member and 403/409 removal errors inside modals', async () => {
    const user = userEvent.setup();
    const activeAdmin = {
      membership_id: 'm-admin-2',
      user_id: 'admin-2',
      full_name: 'Active Admin',
      email: 'active-admin@example.com',
      role_code: 'ADMIN',
      membership_status: 'active',
      is_owner: false,
      warehouse_ids: [],
      warehouse_codes: [],
    };
    const inactiveAdmin = {
      membership_id: 'm-admin-3',
      user_id: 'admin-3',
      full_name: 'Inactive Admin',
      email: 'inactive-admin@example.com',
      role_code: 'ADMIN',
      membership_status: 'inactive',
      is_owner: false,
      warehouse_ids: [],
      warehouse_codes: [],
    };

    rpc.mockResolvedValue({ data: [activeAdmin, inactiveAdmin, member], error: null });
    renderPage();

    expect(await screen.findByText('active-admin@example.com')).toBeInTheDocument();

    // Active peer Admin has Transfer ownership option for Owner
    await user.click(document.getElementById('btn-member-actions-admin-2')!);
    expect(await screen.findByRole('menuitem', { name: 'Chuyển quyền sở hữu' })).toBeInTheDocument();
    await user.keyboard('{Escape}');

    // Inactive peer Admin does NOT have Transfer ownership option
    await user.click(document.getElementById('btn-member-actions-admin-3')!);
    expect(await screen.findByRole('menuitem', { name: 'Kích hoạt' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Chuyển quyền sở hữu' })).not.toBeInTheDocument();
    await user.keyboard('{Escape}');

    // Duplicate company member invite error maps cleanly inside invite modal
    await user.click(screen.getByRole('button', { name: 'Tạo lời mời' }));
    const inviteDialog = screen.getByRole('dialog');
    await user.type(within(inviteDialog).getByPlaceholderText('member@example.com'), 'staff@example.com');
    await user.click(within(inviteDialog).getByRole('checkbox'));
    invoke.mockResolvedValueOnce({
      data: null,
      error: { context: new Response(JSON.stringify({ error: 'member already belongs to this company' }), { status: 409 }) },
    });
    await user.click(within(inviteDialog).getByRole('button', { name: 'Tạo lời mời' }));
    expect(await within(inviteDialog).findByRole('alert')).toHaveTextContent(
      'Email này đã là thành viên trong công ty của bạn.'
    );
    await user.click(within(inviteDialog).getByRole('button', { name: 'Hủy' }));

    // 403 member_remove_forbidden shows localized error inside removal modal
    await user.click(document.getElementById('btn-member-actions-member-1')!);
    await user.click(await screen.findByRole('menuitem', { name: 'Xóa vĩnh viễn khỏi công ty' }));
    const removeDialog = screen.getByRole('dialog');
    await user.type(
      within(removeDialog).getByLabelText('Nhập lại địa chỉ email của thành viên'),
      member.email
    );
    invoke.mockResolvedValueOnce({
      data: null,
      error: { context: new Response(JSON.stringify({ error: 'member_remove_forbidden' }), { status: 403 }) },
    });
    await user.click(within(removeDialog).getByRole('button', { name: 'Xóa vĩnh viễn khỏi công ty' }));
    expect(
      await within(removeDialog).findByText('Bạn không có quyền xóa thành viên này.')
    ).toBeInTheDocument();

    // 409 member_remove_changed shows localized error inside removal modal
    invoke.mockResolvedValueOnce({
      data: null,
      error: { context: new Response(JSON.stringify({ error: 'member_remove_changed' }), { status: 409 }) },
    });
    await user.click(within(removeDialog).getByRole('button', { name: 'Xóa vĩnh viễn khỏi công ty' }));
    expect(
      await within(removeDialog).findByText('Thông tin thành viên đã thay đổi. Vui lòng tải lại danh sách.')
    ).toBeInTheDocument();
  });
});
