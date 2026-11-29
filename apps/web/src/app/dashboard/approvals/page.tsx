import type { Metadata } from "next";
import { ApprovalsView } from "@/components/dashboard/views/ApprovalsView";

export const metadata: Metadata = {
  title: "Approvals · KryptWarden",
  description: "Approve or deny over-limit agent payments with your owner wallet.",
};

export default function Page() {
  return (
    <ApprovalsView />
  );
}
