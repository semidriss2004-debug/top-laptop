// Remembers, for the current browser tab only (sessionStorage), that the admin
// panel was open and which tab / sub-tab was shown, so a page refresh returns
// to the same admin view. It holds no credential: the session token is still
// required and checked as before, and the admin view stays noindex.
const KEY = 'top_laptop_admin_view_v1';

export interface AdminViewState {
  open: boolean;
  tab?: string;
  docSubTab?: string;
  employeesSubTab?: string;
}

export function readAdminViewState(): AdminViewState {
  try {
    const raw = sessionStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? { open: parsed.open === true, ...parsed } : { open: false };
  } catch {
    return { open: false };
  }
}

export function saveAdminViewState(patch: Partial<AdminViewState>): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...readAdminViewState(), ...patch }));
  } catch {
    // storage unavailable (private mode): refresh simply returns to the store
  }
}

export function clearAdminViewState(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}
