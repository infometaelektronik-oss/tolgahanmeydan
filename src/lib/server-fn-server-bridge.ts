/**
 * Server utilities bridge for @tanstack/react-start/server
 */
export function getRequest() {
  const token =
    typeof (globalThis as any).__tgGetAdminToken === "function"
      ? ((globalThis as any).__tgGetAdminToken() as string | null)
      : null;
  const headers = new Headers();
  if (token) headers.set("authorization", `Bearer ${token}`);
  return {
    headers,
    url: typeof window !== "undefined" ? window.location.href : "http://localhost:3000",
  };
}

export function getCookie(_name: string) {
  return null;
}

export default {
  getRequest,
  getCookie,
};
