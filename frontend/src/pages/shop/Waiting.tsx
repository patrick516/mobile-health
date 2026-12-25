import { useQuery } from "@tanstack/react-query";
import { get } from "./shared";

export default function Waiting({ products, onPick }: { products: any[]; onPick: (rx: any, cart: any[], missing: string[]) => void }) {
  const { data = [] } = useQuery({ queryKey: ["shop-prescriptions"], queryFn: get("/shop/prescriptions"), refetchInterval: 15000 });
  if (!data.length) return null;
  const pick = (rx: any) => {
    const cart: any[] = [], missing: string[] = [];
    for (const item of rx.items) {
      const left = item.quantityRequested - item.quantityFulfilled;
      if (left <= 0) continue;
      const p = products.find((x) => x.name.toLowerCase() === item.drugName.toLowerCase());
      if (p?.stock) cart.push({ ...p, quantity: Math.min(left, p.stock) });
      else missing.push(item.drugName);
    }
    onPick(rx, cart, missing);
  };
  return (
    <div className="mb-3 rounded-lg bg-amber-50 p-3 text-sm">
      <p className="font-semibold">Waiting prescriptions ({data.length})</p>
      {data.map((rx: any) => (
        <button key={rx.id} onClick={() => pick(rx)} className="block w-full border-t border-amber-200 py-2 text-left">
          <b>{rx.patientName}</b>: {rx.items.map((i: any) => `${i.drugName} x ${i.quantityRequested - i.quantityFulfilled}`).join(", ")}
        </button>
      ))}
    </div>
  );
}
