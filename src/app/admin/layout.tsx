import Link from "next/link";
import type { ReactNode } from "react";

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <div className="page">
      <header className="admin-header">
        <strong>Creator Links</strong>
        <nav>
          <Link href="/admin/hotels">Hotels</Link>
          <Link href="/admin/creators">Creators</Link>
          <Link href="/admin/billing">Billing</Link>
          <Link href="/admin/outbox">Outbox</Link>
          <Link href="/admin/finder">Find booking system</Link>
        </nav>
      </header>
      {children}
    </div>
  );
}
