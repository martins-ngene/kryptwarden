import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "aos/dist/aos.css";
import "@/components/landing/landing.css";
import Landing from "@/components/landing/Landing";

export const metadata: Metadata = {
  title: "KryptWarden — Spend controls for AI agents on Stellar",
  description:
    "Policy-enforced Soroban smart wallets for AI agents: on-chain USDC budgets, owner-approved holds, an instant kill switch and zero-XLM x402 payments.",
  openGraph: {
    title: "KryptWarden — Spend controls for AI agents on Stellar",
    description: "Budget, approve, pause and audit every AI agent payment on Stellar.",
    images: ["/brand/icon-512.png"],
  },
};

/* Runs before paint so the first frame is already in the right theme (shares the dashboard's "bw-theme" key). */
const THEME_BOOT = `try{var t=localStorage.getItem("bw-theme");if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: light)").matches?"light":"dark";document.documentElement.setAttribute("data-kl-theme",t)}catch(e){}`;

export default function Home() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      <Landing />
    </>
  );
}
