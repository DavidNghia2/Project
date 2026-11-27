import React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from './useAuth';

export const MemberRoute: React.FC = () => {
  const { user } = useAuth();
  const isAccessReady = !user?.accessStatus || user.accessStatus === 'ready';

  if (!user?.company || !user.role || !isAccessReady) {
    return <Navigate to="/account" replace />;
  }

  return <Outlet />;
};
