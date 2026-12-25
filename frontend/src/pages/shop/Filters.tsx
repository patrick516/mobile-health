import DateField from "../../components/shadcn/date-field";
import Select from "../../components/shadcn/select";
import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import api from "../../services/api";
import { card, input } from "./shared";

const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const ago = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d); };
const year = () => new Date().getFullYear();
const RANGES: [string, () => [string, string]][] = [
  ["Today", () => [ago(0), ago(0)]],
  ["7 days", () => [ago(6), ago(0)]],
  ["30 days", () => [ago(29), ago(0)]],
  ["This month", () => [ago(0).slice(0, 8) + "01", ago(0)]],
  ["This year", () => [`${year()}-01-01`, ago(0)]],
  ["Last year", () => [`${year() - 1}-01-01`, `${year() - 1}-12-31`]],
  ["All time", () => ["", ""]],
];

export function useReport() {
  const [f, setF] = useState({ range: "30 days", from: ago(29), to: ago(0), group: "", payment: "", q: "" });
  const { range, ...params } = f;
  const query = useQuery({
    queryKey: ["shop-report", params],
    queryFn: () => api.get("/shop/report", { params }).then((r) => r.data.data),
    placeholderData: keepPreviousData,
  });
  const set = (change: Partial<typeof f>) => setF((old) => ({ ...old, ...change }));
  const bar = (
    <div className={`${card} space-y-3`}>
      <div className="flex flex-wrap gap-2">
        {RANGES.map(([label, dates]) => (
          <button key={label} onClick={() => { const [from, to] = dates(); set({ range: label, from, to }); }}
            className={`rounded-full px-3 py-1 text-sm ${range === label ? "bg-teal-700 text-white" : "bg-gray-100"}`}>{label}</button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        <DateField placeholder="From" value={f.from} onChange={(v) => set({ range: "", from: v })} />
        <DateField placeholder="To" value={f.to} onChange={(v) => set({ range: "", to: v })} />
        <Select value={f.group} onChange={(v) => set({ group: String(v) })} placeholder="Group: automatic" options={[{ value: "", label: "Group: automatic" }, { value: "day", label: "By day" }, { value: "month", label: "By month" }, { value: "year", label: "By year" }]} />
        <Select value={f.payment} onChange={(v) => set({ payment: String(v) })} placeholder="All payments" options={[{ value: "", label: "All payments" }, ...[{ value: "CASH", label: "Cash" }, { value: "AIRTEL_MONEY", label: "Airtel Money" }, { value: "TNM_MPAMBA", label: "TNM Mpamba" }]]} />
        <input className={input} placeholder="Filter by drug..." value={f.q} onChange={(e) => set({ q: e.target.value })} />
      </div>
    </div>
  );
  return { ...query, bar, filters: f };
}
