// Begin a verified signup. The backend sends the code without issuing a session.

import { backendFetch } from "@/lib/backend";

export async function POST(request: Request) {
  let body: { name?: string; email?: string; password?: string; accepted?: boolean };
  try {
    body = await request.json();
  } catch {
    return Response.json({ message: "Invalid request body." }, { status: 400 });
  }

  if (body.accepted !== true) return Response.json({ message: "Accept the Terms of Service and Privacy Policy to continue." }, { status: 400 });
  const result = await backendFetch<{ message: string; expiresIn: number }>("/users/signup/request", {
    method: "POST",
    body: JSON.stringify({
      name: (body.name ?? "").trim(),
      email: (body.email ?? "").trim(),
      password: body.password ?? "",
    }),
  });

  if (!result.ok) {
    return Response.json({ message: result.message }, { status: result.status });
  }

  return Response.json(result.data, { status: 200 });
}
