import type { ReactNode } from "react";
import { PageEnter } from "@/components/dashboard/PageEnter";

/** Re-mounts on every navigation, so each page plays its enter animation. */
export default function DashboardTemplate({ children }: { children: ReactNode }) {
  return <PageEnter>{children}</PageEnter>;
}
