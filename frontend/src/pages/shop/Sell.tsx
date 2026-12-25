import Select from "../../components/shadcn/select";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "../../services/api";
import Waiting from "./Waiting";
import { get, mwk, err, card, input, btn } from "./shared";

export default function Sell() {
  const qc = useQueryClient();
  const { data: products = [], error } = useQuery({ queryKey: ["shop-products"], queryFn: get("/shop/products") });
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<any[]>([]);
  const [paymentMethod, setPay] = useState("CASH");
  const [customerName, setName] = useState("");
  const [receipt, setReceipt] = useState<any>(null);
  const [rx, setRx] = useState<any>(null);
  const total = cart.reduce((s, i) => s + i.sellingPrice * i.quantity, 0);

  const add = (p: any) => {
    setReceipt(null);
    setCart((c) => c.some((i) => i.id === p.id) ? c : [...c, { ...p, quantity: 1 }]);
  };
  const sale = useMutation({
    mutationFn: () => api.post("/shop/sales", {
      paymentMethod, customerName, requestId: rx?.id,
      items: cart.map((i) => ({ productId: i.id, quantity: i.quantity })),
    }),
    onSuccess: (r) => {
      setReceipt(r.data.data); setCart([]); setName(""); setRx(null);
      qc.invalidateQueries();
    },
  });

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <style>{`@media print { body * { visibility: hidden } #receipt, #receipt * { visibility: visible } #receipt { position: absolute; top: 0; left: 0 } }`}</style>
      <div className={card}>
        <h1 className="mb-3 text-lg font-bold">Sell</h1>
        <Waiting products={products} onPick={(r, items, missing) => { setReceipt(null); setRx({ ...r, missing }); setCart(items); setName(r.patientName); }} />
        {rx && (
          <p className="mb-3 text-sm">Dispensing for <b>{rx.patientName}</b>
            {rx.missing.length > 0 && <span className="text-red-600"> (not in stock: {rx.missing.join(", ")})</span>}
            <button className="ml-2 underline" onClick={() => { setRx(null); setCart([]); setName(""); }}>Cancel</button>
          </p>
        )}
        <input className={input} placeholder="Search drug..." value={search} onChange={(e) => setSearch(e.target.value)} />
        {error && <p className="mt-2 text-sm text-red-600">{err(error)}</p>}
        <div className="mt-3 max-h-96 overflow-y-auto">
          {products.filter((p: any) => p.name.toLowerCase().includes(search.toLowerCase())).map((p: any) => (
            <button key={p.id} disabled={!p.stock} onClick={() => add(p)}
              className="flex w-full justify-between border-b py-2 text-left text-sm disabled:opacity-40">
              <span>{p.name} <span className="text-gray-500">({p.stock} {p.unit})</span></span>
              <span>{mwk(p.sellingPrice)}</span>
            </button>
          ))}
        </div>
      </div>
      <div className={card}>
        {cart.map((i) => (
          <div key={i.id} className="mb-2 flex items-center gap-2 text-sm">
            <span className="flex-1">{i.name}</span>
            <input type="number" min={1} max={i.stock} className="w-20 rounded border px-2 py-1" value={i.quantity || ""}
              onChange={(e) => setCart(cart.map((x) => x.id === i.id ? { ...x, quantity: Number(e.target.value) } : x))} />
            <button onClick={() => setCart(cart.filter((x) => x.id !== i.id))} className="text-red-600">Remove</button>
          </div>
        ))}
        <p className="my-3 text-xl font-bold">Total: {mwk(total)}</p>
        <input className={input} placeholder="Customer name (optional)" value={customerName} onChange={(e) => setName(e.target.value)} />
        <div className="my-2"><Select value={paymentMethod} onChange={(v) => setPay(String(v))} placeholder="Payment method" options={[{ value: "CASH", label: "Cash" }, { value: "AIRTEL_MONEY", label: "Airtel Money" }, { value: "TNM_MPAMBA", label: "TNM Mpamba" }]} /></div>
        <button className={btn} disabled={!cart.length || sale.isPending} onClick={() => sale.mutate()}>Complete sale</button>
        {sale.error && <p className="mt-2 text-sm text-red-600">{err(sale.error)}</p>}
        {receipt && (
          <div id="receipt" className="mt-4 border-t pt-3 text-sm">
            <p className="font-bold">Receipt {receipt.id.slice(0, 8).toUpperCase()}</p>
            <p>{new Date(receipt.createdAt).toLocaleString()}</p>
            {receipt.items.map((i: any) => <p key={i.id}>{i.productName} x {i.quantity} = {mwk(i.quantity * Number(i.unitPrice))}</p>)}
            <p className="font-bold">Total: {mwk(receipt.total)} ({receipt.paymentMethod.replace("_", " ")})</p>
            <button className="mt-2 text-teal-700 underline print:hidden" onClick={() => window.print()}>Print receipt</button>
          </div>
        )}
      </div>
    </div>
  );
}
