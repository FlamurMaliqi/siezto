import Link from "next/link";
import type { ReactNode } from "react";
import { requireHotel } from "../session";

// Every setup page needs a signed-in hotel, and shows only that hotel.
export default async function SetupLayout({ children }: { children: ReactNode }) {
  const { hotel, email } = await requireHotel();
  return (
    <>
      <header className="hotel-header">
        <Link href="/hotel" className="brand">
          Creator Links
        </Link>
        <form method="post" action="/hotel/sign-out" className="signed-in">
          <span>
            <strong>{hotel.name}</strong>
            <span className="note"> · {email}</span>
          </span>
          <button className="link-button">Sign out</button>
        </form>
      </header>
      {children}
    </>
  );
}
