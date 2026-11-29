import type { Metadata } from "next";
import { Suspense } from "react";
import { LedgerView } from "@/components/dashboard/views/LedgerView";

export const metadata: Metadata = {
  title: "Spend Ledger · KryptWarden",
  description: "On-chain spend ledger and audit proofs.",
};

export default function Page() {
  return (
    <Suspense>
      <LedgerView />
    </Suspense>
  );
}
