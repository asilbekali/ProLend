import type { Metadata } from "next";
import Link from "next/link";
import Frame from "@/components/frame";
import LogoMark from "@/components/logo-mark";
import Wordmark from "@/components/wordmark";
import { CONTACT } from "@/components/landing/contact";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "Terms for using TH-Labs dubbing and translation services.",
  alternates: { canonical: "/terms" },
};

const sections = [
  { title: "Using TH-Labs", text: "TH-Labs provides tools for dubbing and translating audio and video. You are responsible for how you use the service and for complying with applicable laws." },
  { title: "Your account", text: "Provide accurate account information, keep your sign-in details secure, and tell us if you believe someone else has accessed your account." },
  { title: "Your content", text: "Only upload, capture, translate, or share content when you have the necessary rights and permissions. You remain responsible for your content and how you use the results." },
  { title: "Translation results", text: "Automated translations and generated audio can contain errors. Review the results before relying on or sharing them, especially in important conversations." },
  { title: "Plans and availability", text: "The features, usage limits, and prices available to you are shown in the service. We may update the service, and availability can be affected by maintenance or third-party services." },
  { title: "Privacy", text: "Our Privacy Policy explains the information we process when you use the website, Studio, and browser extension." },
  { title: "Changes to these terms", text: "We may update these terms as the service changes. The current version and its date will be available on this page." },
];

export default function TermsPage() {
  return (
    <main className="flex flex-1 flex-col">
      <Frame as="header" className="border-b border-line">
        <nav className="flex h-16 items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5 text-text"><LogoMark className="h-6 w-6 shrink-0" /><Wordmark className="text-[18px]" /></Link>
          <Link href="/" className="text-sm text-text-2 hover:text-text">Back to home</Link>
        </nav>
      </Frame>
      <Frame as="article" className="py-14 md:py-20">
        <div className="mx-auto max-w-3xl">
          <h1 className="text-balance text-[clamp(2rem,5vw,3.4rem)] font-medium leading-[1.05] text-text">Terms of Service</h1>
          <p className="mt-4 font-mono text-xs text-text-3">Last updated: December 2, 2026</p>
          {sections.map((section) => (
            <section key={section.title} className="mt-12">
              <h2 className="text-2xl font-medium text-text sm:text-3xl">{section.title}</h2>
              <p className="mt-4 text-[16px] leading-relaxed text-text-2">{section.text} {section.title === "Privacy" && <Link href="/privacy" className="text-accent hover:underline">Read the Privacy Policy</Link>}</p>
            </section>
          ))}
          <section className="mt-12"><h2 className="text-2xl font-medium text-text sm:text-3xl">Contact</h2><p className="mt-4 text-[16px] leading-relaxed text-text-2">Questions about these terms can be sent to <a href={`mailto:${CONTACT.email}`} className="text-accent hover:underline">{CONTACT.email}</a>.</p></section>
        </div>
      </Frame>
      <Frame as="footer" className="border-t border-line py-10"><p className="mx-auto max-w-3xl text-xs text-text-3">© 2026 TH-Labs · th-labs.uz</p></Frame>
    </main>
  );
}
