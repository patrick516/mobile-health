import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useReport } from "./Filters";
import PdfButton from "./PdfButton";
import { mwk, err, card } from "./shared";

const short = (n: number) => Intl.NumberFormat("en", { notation: "compact" }).format(n);

export default function SalesDashboard() {
  const { data, error, bar, filters } = useReport();
  const change = (key: string) => {
    const was = data.before[key];
    if (!data.from || was <= 0) return null;
    const p = Math.round(((data.now[key] - was) / was) * 100);
    return <p className={`text-xs ${p < 0 ? "text-red-600" : "text-teal-700"}`}>{p >= 0 ? "▲" : "▼"} {Math.abs(p)}% vs previous period</p>;
  };
  const bars = (title: string, rows: any[], x: string) => (
    <div className={card}>
      <h2 className="mb-2 font-bold">{title}</h2>
      <ResponsiveContainer width="100%" height={260}>
        <BarChart data={rows} layout="vertical">
          <XAxis type="number" tickFormatter={short} fontSize={11} />
          <YAxis type="category" dataKey={x} width={120} fontSize={11} />
          <Tooltip formatter={(v) => mwk(Number(v))} />
          <Bar dataKey="revenue" fill="#0f766e" radius={[0, 4, 4, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-bold">Sales Dashboard</h1>
        <PdfButton data={data} filters={filters} />
      </div>
      {bar}
      {error && <p className="text-red-600">{err(error)}</p>}
      {data && <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[["Revenue", "revenue"], ["Gross profit", "profit"], ["Sales", "sales"], ["Units sold", "units"]].map(([label, key]) => (
            <div key={key} className={card}>
              <p className="text-xs text-gray-500">{label}</p>
              <p className="text-xl font-bold">{key === "revenue" || key === "profit" ? mwk(data.now[key]) : data.now[key]}</p>
              {change(key)}
            </div>
          ))}
        </div>
        <div className={card}>
          <h2 className="mb-2 font-bold">Revenue and profit by {data.group}</h2>
          <ResponsiveContainer width="100%" height={280}>
            <AreaChart data={data.series}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="period" fontSize={11} minTickGap={24} />
              <YAxis tickFormatter={short} fontSize={11} />
              <Tooltip formatter={(v) => mwk(Number(v))} />
              <Area dataKey="revenue" name="Revenue" stroke="#0f766e" fill="#ccfbf1" />
              <Area dataKey="profit" name="Profit" stroke="#d97706" fill="#fef3c7" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          {bars("Top 8 drugs by revenue", data.drugs.slice(0, 8), "name")}
          {bars("Payment methods", data.payments, "method")}
        </div>
      </>}
    </div>
  );
}
