// Stream Studio media through the account site while keeping active content
// sandboxed on this origin. Range requests are needed by video/audio players.
const STUDIO = process.env.NEXT_PUBLIC_MAIN_APP_URL || "https://isoqovjorabek2--th-labs-dubbing-web.modal.run";
const FORWARD_HEADERS = ["content-type", "content-length", "content-range", "accept-ranges", "etag", "last-modified"];

async function media(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  if (!path.length || path.some((part) => !part || part === "." || part === ".." || /[\\/]/.test(part))) {
    return new Response("Invalid media path", { status: 400 });
  }
  const target = new URL(`/media/${path.map(encodeURIComponent).join("/")}`, STUDIO);
  target.search = new URL(request.url).search;
  const headers = new Headers();
  for (const key of ["range", "if-range", "if-none-match", "if-modified-since"]) {
    const value = request.headers.get(key);
    if (value) headers.set(key, value);
  }
  let upstream: Response;
  try {
    upstream = await fetch(target, { method: request.method, headers, cache: "no-store", signal: request.signal });
  } catch {
    return new Response("Media is temporarily unavailable", { status: 502 });
  }
  const resultHeaders = new Headers({
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "private, no-store",
  });
  for (const key of FORWARD_HEADERS) {
    const value = upstream.headers.get(key);
    if (value) resultHeaders.set(key, value);
  }
  const body = request.method === "HEAD" || [204, 205, 304].includes(upstream.status) ? null : upstream.body;
  return new Response(body, { status: upstream.status, headers: resultHeaders });
}

export const GET = media;
export const HEAD = media;
