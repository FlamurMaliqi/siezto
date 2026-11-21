import type { Metadata } from "next";
import type { ReactNode } from "react";

// The hotel's own pages: signing in, and setting up Creator Links.
export const metadata: Metadata = {
  title: "Creator Links for hotels",
  referrer: "no-referrer",
};

export default function HotelLayout({ children }: { children: ReactNode }) {
  return <div className="hotel-page">{children}</div>;
}
