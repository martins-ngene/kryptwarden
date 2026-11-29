import type { Metadata } from "next";
import { WalletView } from "@/components/dashboard/views/WalletView";

export const metadata: Metadata = {
  title: "Wallet · KryptWarden",
  description: "Deploy, fund and protect your KryptWarden smart wallet.",
};

export default function Page() {
  return (
    <WalletView />
  );
}
