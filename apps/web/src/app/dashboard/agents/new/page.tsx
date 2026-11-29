import type { Metadata } from "next";
import { RegisterView } from "@/components/dashboard/views/RegisterView";

export const metadata: Metadata = {
  title: "Register Agent · KryptWarden",
  description: "Register an AI agent and sign its on-chain spending policy.",
};

export default function Page() {
  return (
    <RegisterView />
  );
}
