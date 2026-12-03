import type { Metadata } from "next";
import type { ReactNode } from "react";

// The hotel's own pages: signing in, and setting up Siezto.
export const metadata: Metadata = {
  title: "Siezto for hotels",
  referrer: "no-referrer",
};

export default function HotelLayout({ children }: { children: ReactNode }) {
  return <div className="hotel-page">{children}</div>;
}
