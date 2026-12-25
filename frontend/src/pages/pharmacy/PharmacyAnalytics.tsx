import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart as RBarChart,
  Bar as RBar,
  XAxis as RXAxis,
  YAxis as RYAxis,
  Tooltip as RTooltip,
  ResponsiveContainer as RResponsiveContainer,
  CartesianGrid as RCartesianGrid,
  LineChart as RLineChart,
  Line as RLine,
} from "recharts";
import {
  BarChart3,
  ClipboardCheck,
  Clock,
  PackageCheck,
  TrendingDown,
  AlertTriangle,
} from "lucide-react";
import api from "../../services/api";

const RANGES = [7, 14, 30, 60, 90];

const nf = new Intl.NumberFormat();

function Stat({
  label,
  value,
  sub,
  icon: Icon,
  tone = "teal",
}: {
  label: string;
  value: string | number;
  sub?: string;
  icon: any;
  tone?: "teal" | "red" | "amber" | "gray";
}) {
  const tones = {
    teal: "bg-teal-50 text-teal-700",
    red: "bg-red-50 text-red-700",
    amber: "bg-amber-50 text-amber-700",
    gray: "bg-gray-100 text-gray-600",
  };
  return (
    <div className="card p-4">
      <div className="flex items-center gap-3">
        <div className={`p-2 rounded-lg ${tones[tone]}`}>
          <Icon size={18} />
        </div>
        <div className="min-w-0">
          <p className="text-xs text-gray-500 font-medium uppercase tracking-wide truncate">
            {label}
          </p>
          <p className="text-2xl font-bold text-gray-900 mt-0.5">{value}</p>
          {sub && <p className="text-xs text-gray-400 mt-0.5">{sub}</p>}
        </div>
      </div>
    </div>
  );
}

export default function PharmacyAnalytics() {
  const [days, setDays] = useState(30);

  const { data, isLoading } = useQuery({
    queryKey: ["pharmacy-analytics", days],
    queryFn: () =>
      api
        .get("/pharmacy/analytics", { params: { days } })
        .then((r) => r.data.data),
    refetchInterval: 30000,
  });

  const p = data?.prescriptions;
  const d = data?.dispensing;
  const st = data?.stock;

  const fillTone =
    (p?.fillRate ?? 0) >= 80 ? "teal" : (p?.fillRate ?? 0) >= 50 ? "amber" : "red";

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
            <BarChart3 size={20} className="text-teal-700" />
            Pharmacy Analytics
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Prescriptions, dispensing volume and stock health — the numbers a
            District Health Officer asks for.
          </p>
        </div>
        <div className="card p-1 flex items-center gap-1">
          {RANGES.map((r) => (
            <button
              key={r}
              onClick={() => setDays(r)}
              className={`text-sm px-3 py-1.5 rounded-lg font-medium transition-colors ${
                days === r
                  ? "bg-teal-700 text-white"
                  : "text-gray-600 hover:bg-gray-100"
              }`}
            >
              {r}d
            </button>
          ))}
        </div>
      </div>

      {isLoading && !data ? (
        <div className="card p-10 text-center text-gray-400 text-sm">
          Loading analytics…
        </div>
      ) : (
        <>
          {/* ── Stage 1: prescriptions ── */}
          <div>
            <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">
              1 · Clinic — prescribed
            </p>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <Stat
                label="Prescriptions"
                value={nf.format(p?.created ?? 0)}
                sub={`last ${days} days`}
                icon={ClipboardCheck}
              />
              <Stat
                label="Fill rate"
                value={`${p?.fillRate ?? 0}%`}
                sub={`${p?.fulfilled ?? 0} of ${p?.created ?? 0} dispensed`}
                icon={PackageCheck}
                tone={fillTone as any}
              />
              <Stat
                label="Avg turnaround"
                value={
                  p?.avgTurnaroundHours == null
                    ? "—"
                    : `${p.avgTurnaroundHours}h`
                }
                sub="prescribed → handed over"
                icon={Clock}
                tone="gray"
              />
              <Stat
                label="Rejected"
                value={
                  p?.byStatus?.find((s: any) => s.status === "REJECTED")?.count ??
                  0
                }
                sub="returned to prescriber"
                icon={AlertTriangle}
                tone="gray"
              />
            </div>
          </div>

          {/* ── Stage 2: pharmacy ── */}
          <div>
            <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">
              2 · Pharmacy — dispensed
            </p>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="card p-5">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-sm font-semibold text-gray-700">
                    Units dispensed per day
                  </h2>
                  <span className="text-xs text-gray-400">
                    {nf.format(d?.totalUnits ?? 0)} units total
                  </span>
                </div>
                <RResponsiveContainer width="100%" height={220}>
                  <RLineChart data={d?.daily ?? []}>
                    <RCartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                    <RXAxis
                      dataKey="date"
                      tick={{ fontSize: 10, fill: "#94a3b8" }}
                      tickFormatter={(v: string) => v.slice(5)}
                    />
                    <RYAxis tick={{ fontSize: 10, fill: "#94a3b8" }} allowDecimals={false} />
                    <RTooltip
                      labelFormatter={(v) => String(v)}
                      formatter={(v: any) => [v, "Units"]}
                    />
                    <RLine
                      type="monotone"
                      dataKey="units"
                      stroke="#0f766e"
                      strokeWidth={2}
                      dot={false}
                    />
                  </RLineChart>
                </RResponsiveContainer>
              </div>

              <div className="card p-5">
                <h2 className="text-sm font-semibold text-gray-700 mb-4">
                  Top drugs dispensed
                </h2>
                {d?.topDrugs?.length ? (
                  <RResponsiveContainer width="100%" height={220}>
                    <RBarChart data={d.topDrugs} layout="vertical" margin={{ left: 8 }}>
                      <RCartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                      <RXAxis
                        type="number"
                        tick={{ fontSize: 10, fill: "#94a3b8" }}
                        allowDecimals={false}
                      />
                      <RYAxis
                        type="category"
                        dataKey="name"
                        width={110}
                        tick={{ fontSize: 10, fill: "#64748b" }}
                      />
                      <RTooltip formatter={(v: any) => [v, "Units"]} />
                      <RBar dataKey="units" fill="#0f766e" radius={[0, 4, 4, 0]} />
                    </RBarChart>
                  </RResponsiveContainer>
                ) : (
                  <div className="h-[220px] flex items-center justify-center text-sm text-gray-400">
                    No dispensing recorded in this period
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ── Stage 3: stock health ── */}
          <div>
            <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">
              3 · Store — stock health
            </p>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
              <Stat
                label="Active stock"
                value={nf.format(st?.activeUnits ?? 0)}
                sub={`${st?.activeBatches ?? 0} batches`}
                icon={PackageCheck}
              />
              <Stat
                label="Low stock"
                value={st?.lowStockCount ?? 0}
                sub="at or below reorder point"
                icon={TrendingDown}
                tone={(st?.lowStockCount ?? 0) > 0 ? "amber" : "teal"}
              />
              <Stat
                label="Expiring ≤30d"
                value={st?.expiringSoonCount ?? 0}
                sub={`${nf.format(st?.expiringSoonUnits ?? 0)} units at risk`}
                icon={AlertTriangle}
                tone={(st?.expiringSoonCount ?? 0) > 0 ? "amber" : "teal"}
              />
              <Stat
                label="Expired (wasted)"
                value={st?.expiredCount ?? 0}
                sub={`${nf.format(st?.expiredUnits ?? 0)} units lost`}
                icon={TrendingDown}
                tone={(st?.expiredCount ?? 0) > 0 ? "red" : "teal"}
              />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="card overflow-hidden">
                <div className="px-4 py-3 border-b border-gray-100 flex items-center gap-2">
                  <AlertTriangle size={15} className="text-amber-600" />
                  <h2 className="text-sm font-semibold text-gray-700">
                    Expiring within 30 days
                  </h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-gray-50 border-b border-gray-100">
                        <th className="text-left px-4 py-2.5 text-xs font-semibold text-gray-500 uppercase">
                          Drug
                        </th>
                        <th className="text-left px-4 py-2.5 text-xs font-semibold text-gray-500 uppercase">
                          Batch
                        </th>
                        <th className="text-right px-4 py-2.5 text-xs font-semibold text-gray-500 uppercase">
                          Qty
                        </th>
                        <th className="text-right px-4 py-2.5 text-xs font-semibold text-gray-500 uppercase">
                          Expires
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {(st?.expiringSoon ?? []).map((b: any) => (
                        <tr key={b.id} className="hover:bg-gray-50">
                          <td className="px-4 py-2.5 font-medium text-gray-900">
                            {b.drugName}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-xs text-gray-500">
                            {b.batchNumber}
                          </td>
                          <td className="px-4 py-2.5 text-right font-bold text-gray-700">
                            {b.quantityRemaining}
                          </td>
                          <td className="px-4 py-2.5 text-right text-amber-700">
                            {new Date(b.expiryDate).toLocaleDateString()}
                          </td>
                        </tr>
                      ))}
                      {!(st?.expiringSoon ?? []).length && (
                        <tr>
                          <td colSpan={4} className="text-center py-6 text-gray-400">
                            Nothing expiring soon
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="card overflow-hidden">
                <div className="px-4 py-3 border-b border-gray-100 flex items-center gap-2">
                  <TrendingDown size={15} className="text-red-600" />
                  <h2 className="text-sm font-semibold text-gray-700">
                    Below reorder point
                  </h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-gray-50 border-b border-gray-100">
                        <th className="text-left px-4 py-2.5 text-xs font-semibold text-gray-500 uppercase">
                          Drug
                        </th>
                        <th className="text-right px-4 py-2.5 text-xs font-semibold text-gray-500 uppercase">
                          Left
                        </th>
                        <th className="text-right px-4 py-2.5 text-xs font-semibold text-gray-500 uppercase">
                          Reorder at
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {(st?.lowStock ?? []).map((b: any, i: number) => (
                        <tr key={i} className="hover:bg-gray-50">
                          <td className="px-4 py-2.5 font-medium text-gray-900">
                            {b.drugName}
                          </td>
                          <td className="px-4 py-2.5 text-right font-bold text-red-600">
                            {b.quantityRemaining}
                          </td>
                          <td className="px-4 py-2.5 text-right text-gray-500">
                            {b.reorderPoint}
                          </td>
                        </tr>
                      ))}
                      {!(st?.lowStock ?? []).length && (
                        <tr>
                          <td colSpan={3} className="text-center py-6 text-gray-400">
                            All stock above reorder point
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>

          {/* ── Prescription status mix ── */}
          <div className="card p-5">
            <h2 className="text-sm font-semibold text-gray-700 mb-4">
              Prescription status mix — last {days} days
            </h2>
            <div className="flex flex-wrap gap-3">
              {(p?.byStatus ?? []).map((s: any) => {
                const tone =
                  s.status === "FULFILLED"
                    ? "bg-green-100 text-green-800"
                    : s.status === "PARTIALLY_FULFILLED"
                      ? "bg-amber-100 text-amber-800"
                      : s.status === "REJECTED"
                        ? "bg-red-100 text-red-800"
                        : "bg-gray-100 text-gray-700";
                return (
                  <div key={s.status} className={`px-3 py-2 rounded-lg ${tone}`}>
                    <span className="text-xs font-semibold uppercase tracking-wide">
                      {s.status.replace(/_/g, " ")}
                    </span>
                    <span className="ml-2 text-lg font-bold">{s.count}</span>
                  </div>
                );
              })}
              {!(p?.byStatus ?? []).length && (
                <span className="text-sm text-gray-400">No prescriptions yet</span>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
