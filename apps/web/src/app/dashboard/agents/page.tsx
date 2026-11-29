import type { Metadata } from "next";
import { Suspense } from "react";
import { AgentsView } from "@/components/dashboard/views/AgentsView";

export const metadata: Metadata = {
  title: "Agents · KryptWarden",
  description: "Agent policies, budgets and controls.",
};

export default function Page() {
  return (
    <Suspense>
      <AgentsView />
    </Suspense>
  );
}
