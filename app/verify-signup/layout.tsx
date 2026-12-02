import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Finish creating your account · TH-Labs",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function VerifySignupLayout({ children }: { children: React.ReactNode }) {
  return children;
}
