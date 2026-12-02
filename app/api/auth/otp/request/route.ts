import { backendFetch } from "@/lib/backend";

export async function POST(request: Request) {
  let body: { email?: string };
  try {
    body = await request.json();
  } catch {
    return Response.json({ message: "Invalid request body." }, { status: 400 });
  }
  const result = await backendFetch<{ message: string }>("/auth/otp/request", {
    method: "POST",
    body: JSON.stringify({ email: (body.email ?? "").trim() }),
  });
  return result.ok
    ? Response.json(result.data, { status: result.status })
    : Response.json({ message: result.message }, { status: result.status });
}
