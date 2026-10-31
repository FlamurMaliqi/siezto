import { headers } from "next/headers";

// The address creators' links start with: PUBLIC_BASE_URL, or else the
// address the admin was opened on.
export async function publicBaseUrl(): Promise<string> {
  if (process.env.PUBLIC_BASE_URL) return process.env.PUBLIC_BASE_URL.replace(/\/+$/, "");
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "localhost:3000";
  const protocol = requestHeaders.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${protocol}://${host}`;
}

// Where a booking system sends the hotel back after it approved Creator
// Links. It has to match the address registered with the booking system.
export async function connectReturnUrl(system: string): Promise<string> {
  return `${await publicBaseUrl()}/admin/connect/${system}`;
}
