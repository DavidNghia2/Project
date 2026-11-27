import React from 'react';
import { useAuth } from '../features/auth';
import { MockUsersView } from '../features/users-rbac/components/MockUsersView';
import { SupabaseUsersView } from '../features/users-rbac/components/SupabaseUsersView';

export const SupabaseUsersPage = SupabaseUsersView;

export const UsersPage: React.FC = () => {
  const { isMockMode } = useAuth();
  return isMockMode ? <MockUsersView /> : <SupabaseUsersView />;
};
