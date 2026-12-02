import { backendFetch, jsonWithCookies } from "@/lib/backend";
import { mintHandoff, type BackendAuthResponse } from "@/lib/handoff";

export async function POST(request: Request) {
  let body: { email?: string; code?: string; accepted?: boolean };
  try {
    body = await request.json();
  } catch {
    return Response.json({ message: "Invalid request body." }, { status: 400 });
  }
  if (body.accepted !== true) return Response.json({ message: "Accept the Terms of Service and Privacy Policy to continue." }, { status: 400 });
  const result = await backendFetch<BackendAuthResponse>("/users/signup/verify", {
    method: "POST",
    body: JSON.stringify({ email: (body.email ?? "").trim(), code: body.code ?? "" }),
  });
  if (!result.ok) return Response.json({ message: result.message }, { status: result.status });
  const handoff = await mintHandoff(result.data, body.accepted);
  if (!handoff.ok) return Response.json({ message: handoff.message }, { status: handoff.status });
  return jsonWithCookies(handoff.data, 200, result.setCookie);
}
