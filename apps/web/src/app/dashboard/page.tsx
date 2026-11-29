import type { Metadata } from "next";
import { OverviewView } from "@/components/dashboard/views/OverviewView";

export const metadata: Metadata = {
  title: "Overview · KryptWarden",
  description: "Live spend, approvals and policy decisions for your KryptWarden smart wallet and its AI agents.",
};

export default function Page() {
  return (
    <OverviewView />
  );
}
