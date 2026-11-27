export * from './types';
export * from './authService';
export * from './supabaseAuthService';
export {
  AUTH_SESSION_STORAGE_KEY,
  evaluatePasswordPolicy,
  isValidEmailFormat,
  computeAvatarInitials,
  type PasswordPolicyEvaluation,
} from './authUtils';
