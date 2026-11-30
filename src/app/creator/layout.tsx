import type { Metadata } from "next";
import type { ReactNode } from "react";

// The creator's own pages: signing in, their hotels and links, Instagram and
// the questions their followers ask.
export const metadata: Metadata = {
  title: "Creator Links for creators",
  referrer: "no-referrer",
};

export default function CreatorLayout({ children }: { children: ReactNode }) {
  return <div className="creator-page">{children}</div>;
}
