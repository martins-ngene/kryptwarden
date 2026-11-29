import { redirect } from "next/navigation";

/** The overview moved to /dashboard. Keep old links (and ?wallet=) working. */
export default async function OverviewRedirect({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const wallet = typeof sp.wallet === "string" ? `?wallet=${encodeURIComponent(sp.wallet)}` : "";
  redirect(`/dashboard${wallet}`);
}
