"use client";

// Begin email verification for a new account. No session is issued at this step.
//
// Talks to: POST /api/auth/register  (proxies the backend
// POST /v1/users/signup/request)
//
// Request body:
//   { name: string; email: string; password: string }
//
// Response: { message, expiresIn }. The code is sent by email.

import { useMutation } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";

export type RegisterPayload = {
  name: string;
  email: string;
  password: string;
  accepted: boolean;
};

export function useRegisterMutation() {
  return useMutation({
    mutationFn: (payload: RegisterPayload) =>
      apiFetch<{ message: string; expiresIn: number }>("/api/auth/register", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
  });
}
