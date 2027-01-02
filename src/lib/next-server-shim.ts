/**
 * Minimal Express/Web-API shim for Next.js `NextRequest` / `NextResponse` types
 * used by the embedded Stream-Core-Engine-v2 browse API route modules.
 */

export class NextRequest extends Request {
  public readonly nextUrl: URL;
  constructor(input: string | URL | Request, init?: RequestInit) {
    super(input as any, init);
    this.nextUrl = new URL(this.url, "http://localhost:3000");
  }
}

export class NextResponse extends Response {
  static json(body: unknown, init?: ResponseInit): NextResponse {
    const headers = new Headers(init?.headers);
    if (!headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json; charset=utf-8");
    }
    return new NextResponse(JSON.stringify(body), {
      ...init,
      headers,
    });
  }

  static redirect(url: string | URL, status = 302): NextResponse {
    return new NextResponse(null, {
      status,
      headers: { Location: String(url) },
    });
  }
}
