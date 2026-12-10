// Supabase client + a small auth layer for the admin-only Back Log.
// Replaces the old Firebase Auth (Google popup). Sign-in is email + password;
// the admin account is created in the Supabase dashboard (no public sign-up in the UI).
import { createClient, type Session } from "@supabase/supabase-js";

// Publishable key: safe to ship in the browser. Data access is decided by Row Level Security
// (public.analyses is readable/writable only by users listed in public.app_admins).
const SUPABASE_URL = "https://sbsdxppfsqtixkvznarm.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_bB8wul2MPZQgRkGJ-cmpvw_PjDdKgyv";

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true },
});

export interface AppUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  displayName: string | null;
  photoURL: string | null;
}

function toAppUser(session: Session | null): AppUser | null {
  const u = session?.user;
  if (!u) return null;
  return {
    uid: u.id,
    email: u.email ?? null,
    emailVerified: Boolean(u.email_confirmed_at || u.confirmed_at),
    displayName: (u.user_metadata?.full_name as string) || u.email || null,
    photoURL: (u.user_metadata?.avatar_url as string) || null,
  };
}

let currentUser: AppUser | null = null;

/** Mirrors the shape the app used with Firebase: `auth.currentUser`. */
export const auth = {
  get currentUser(): AppUser | null {
    return currentUser;
  },
};

export function onAuthStateChanged(cb: (user: AppUser | null) => void): () => void {
  // Fires INITIAL_SESSION immediately, then on every sign-in / sign-out / token refresh.
  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    currentUser = toAppUser(session);
    cb(currentUser);
  });
  return () => data.subscription.unsubscribe();
}

// ---- Sign-in dialog bridge -------------------------------------------------
// requestSignIn() opens <LoginModal/> and resolves once the user has signed in.
// If the dialog is closed, it rejects with code "auth/popup-closed-by-user"
// (same code the Firebase popup used, so existing callers keep working).

type Pending = { resolve: (v: { user: AppUser }) => void; reject: (e: unknown) => void };
let pending: Pending | null = null;
const listeners = new Set<(open: boolean) => void>();

export function subscribeSignInDialog(fn: (open: boolean) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function setDialogOpen(open: boolean) {
  listeners.forEach((fn) => fn(open));
}

export function requestSignIn(): Promise<{ user: AppUser }> {
  if (currentUser) return Promise.resolve({ user: currentUser });
  pending?.reject(Object.assign(new Error("Superseded"), { code: "auth/popup-closed-by-user" }));
  return new Promise((resolve, reject) => {
    pending = { resolve, reject };
    setDialogOpen(true);
  });
}

export async function submitSignIn(email: string, password: string): Promise<void> {
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw error;
  const user = toAppUser(data.session);
  currentUser = user;
  setDialogOpen(false);
  if (user) pending?.resolve({ user });
  pending = null;
}

export function cancelSignIn() {
  setDialogOpen(false);
  pending?.reject(Object.assign(new Error("Sign-in cancelled"), { code: "auth/popup-closed-by-user" }));
  pending = null;
}

export async function signOutUser(): Promise<void> {
  await supabase.auth.signOut();
}
