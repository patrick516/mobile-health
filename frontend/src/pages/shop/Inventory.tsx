import Select from "../../components/shadcn/select";
import { useState } from "react";
import { mwk, card, input } from "./shared";

export default function Inventory({ products }: { products: any[] }) {
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const state = (p: any) => (!p.stock ? "Out" : p.low ? "Low" : "OK");
  const rows = products.filter((p) => p.name.toLowerCase().includes(q.toLowerCase())
    && (!category || p.category === category) && (!status || state(p) === status));
  return (
    <div className={`${card} overflow-x-auto`}>
      <div className="mb-3 grid gap-2 md:grid-cols-3">
        <input className={input} placeholder="Search drug..." value={q} onChange={(e) => setQ(e.target.value)} />
        <Select value={category} onChange={(v) => setCategory(String(v))} placeholder="All categories" options={[{ value: "", label: "All categories" }, ...[...new Set(products.map((p) => p.category))].map((c) => ({ value: c, label: c }))]} />
        <Select value={status} onChange={(v) => setStatus(String(v))} placeholder="All stock levels" options={[{ value: "", label: "All stock levels" }, ...["OK", "Low", "Out"].map((s) => ({ value: s, label: s }))]} />
      </div>
      <table className="w-full text-left text-sm">
        <thead><tr><th>Drug</th><th>Category</th><th>Stock</th><th>Price</th><th>Status</th></tr></thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id} className="border-t">
              <td className="py-2">{p.name}</td><td>{p.category}</td><td>{p.stock} {p.unit}</td><td>{mwk(p.sellingPrice)}</td>
              <td className={state(p) === "OK" ? "text-teal-700" : "text-red-600"}>{state(p)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
