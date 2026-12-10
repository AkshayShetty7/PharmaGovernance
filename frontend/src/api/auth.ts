/** POC sign-in client (POST /api/auth/login). Demo only - see backend/src/middleware/auth.ts. */
import { ApiError } from "./client";

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "http://localhost:4000";

export interface SignedInUser {
  id: string;
  fullName: string;
  email: string;
}

export async function login(username: string, password: string): Promise<SignedInUser> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/auth/login`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
  } catch {
    throw new ApiError("Can't reach the server. Check that the backend is running.", 0);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(body.error ?? `Sign-in failed (${res.status})`, res.status);
  return body as SignedInUser;
}