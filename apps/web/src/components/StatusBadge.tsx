import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  PauseCircle,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";

/**
 * Unambiguous status badges pairing color + distinct iconography + explicit text
 * (WCAG 1.4.1 Use of Color & Section 5 UI/UX Brief).
 */
export function StatusBadge({
  status,
}: {
  status:
    | "Active"
    | "Paused"
    | "Revoked"
    | "Expired"
    | "Settled"
    | "Rejected"
    | "Pending"
    | "Approved"
    | "Denied"
    | "Consumed"
    | "Cancelled";
}) {
  switch (status) {
    case "Active":
      return (
        <span className="kw-badge inline-flex items-center gap-1.5 rounded-full border border-emerald-700/30 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-900">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
          Active
        </span>
      );
    case "Settled":
    case "Consumed":
      return (
        <span className="kw-badge inline-flex items-center gap-1.5 rounded-full border border-emerald-700/30 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-900">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
          Settled
        </span>
      );
    case "Approved":
      return (
        <span className="kw-badge inline-flex items-center gap-1.5 rounded-full border border-teal-700/30 bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-900">
          <CheckCircle2 className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
          Owner Approved
        </span>
      );
    case "Pending":
      return (
        <span className="kw-badge inline-flex items-center gap-1.5 rounded-full border border-amber-700/40 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-950">
          <Clock className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
          Held · Needs Approval
        </span>
      );
    case "Paused":
      return (
        <span className="kw-badge inline-flex items-center gap-1.5 rounded-full border border-slate-500/40 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-800">
          <PauseCircle className="h-3.5 w-3.5 text-slate-700" aria-hidden="true" />
          Paused
        </span>
      );
    case "Rejected":
    case "Denied":
      return (
        <span className="kw-badge inline-flex items-center gap-1.5 rounded-full border border-rose-700/35 bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-950">
          <XCircle className="h-3.5 w-3.5 text-rose-700" aria-hidden="true" />
          {status === "Denied" ? "Denied by Owner" : "Rejected"}
        </span>
      );
    case "Revoked":
    case "Cancelled":
      return (
        <span className="kw-badge inline-flex items-center gap-1.5 rounded-full border border-red-800/40 bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-950">
          <Ban className="h-3.5 w-3.5 text-red-800" aria-hidden="true" />
          {status}
        </span>
      );
    case "Expired":
    default:
      return (
        <span className="kw-badge inline-flex items-center gap-1.5 rounded-full border border-orange-700/35 bg-orange-50 px-2.5 py-0.5 text-xs font-semibold text-orange-950">
          <AlertTriangle className="h-3.5 w-3.5 text-orange-700" aria-hidden="true" />
          Expired
        </span>
      );
  }
}

export function ReconciliationBadge({
  matched,
  checkedAt,
}: {
  matched: boolean;
  checkedAt?: string;
}) {
  if (matched) {
    return (
      <span
        title={checkedAt ? `Last verified against Soroban RPC at ${checkedAt}` : undefined}
        className="kw-badge inline-flex items-center gap-1.5 rounded-full border border-emerald-700/35 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-900"
      >
        <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
        On-Chain State Verified (100% Match)
      </span>
    );
  }
  return (
    <span className="kw-badge inline-flex items-center gap-1.5 rounded-full border border-rose-700/40 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-950">
      <ShieldAlert className="h-4 w-4 text-rose-700" aria-hidden="true" />
      Reconciliation Mismatch Flagged
    </span>
  );
}
