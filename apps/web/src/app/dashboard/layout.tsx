import type { ReactNode } from "react";
import "@fontsource-variable/inter";
import "./dashboard.css";
import { Shell } from "@/components/dashboard/Shell";

/** Every dashboard route shares one shell: sidebar, top bar, activity panel, ⌘K, toasts. */
export default function DashboardLayout({ children }: { children: ReactNode }) {
  return <Shell>{children}</Shell>;
}
