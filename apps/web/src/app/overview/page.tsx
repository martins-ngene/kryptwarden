import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "./overview.css";
import OverviewDashboard from "@/components/overview/OverviewDashboard";

export const metadata: Metadata = {
  title: "Overview · KryptWarden",
  description: "Live spend, approvals and policy decisions for your KryptWarden smart wallet and its AI agents.",
};

export default function OverviewPage() {
  return <OverviewDashboard />;
}
