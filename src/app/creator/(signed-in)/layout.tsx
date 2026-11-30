import Link from "next/link";
import type { ReactNode } from "react";
import { requireCreator } from "../session";

// Every page here needs a signed-in creator, and shows only that creator.
export default async function SignedInLayout({ children }: { children: ReactNode }) {
  const { creator, email } = await requireCreator();
  return (
    <>
      <header className="creator-header">
        <Link href="/creator" className="brand">
          Creator Links
        </Link>
        <form method="post" action="/creator/sign-out" className="signed-in">
          <span>
            <strong>{creator.name}</strong>
            <span className="note"> · {email}</span>
          </span>
          <button className="link-button">Sign out</button>
        </form>
        <nav className="creator-nav">
          <Link href="/creator">Hotels</Link>
          <Link href="/creator/instagram">Instagram</Link>
          <Link href="/creator/questions">Questions</Link>
        </nav>
      </header>
      {children}
    </>
  );
}
