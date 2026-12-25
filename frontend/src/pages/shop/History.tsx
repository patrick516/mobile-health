import { useReport } from "./Filters";
import PdfButton from "./PdfButton";
import { mwk, err, card, btn } from "./shared";

export default function History() {
  const { data, error, bar, filters } = useReport();
  const rows: any[] = data?.rows ?? [];
  const download = () => {
    const cell = (v: unknown) => `"${String(v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
    const csv = [["Date", "Customer", "Drugs", "Payment", "Revenue", "Profit"],
      ...rows.map((r) => [new Date(r.date).toLocaleString(), r.customer, r.drugs, r.payment, r.revenue, r.profit])]
      .map((line) => line.map(cell).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `sales_${data.from}_to_${data.to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold">Sales History</h1>
        <div className="flex flex-wrap gap-2">
          <PdfButton data={data} filters={filters} />
          <button className={btn} disabled={!rows.length} onClick={download}>Export to Excel (CSV)</button>
        </div>
      </div>
      {bar}
      {error && <p className="text-red-600">{err(error)}</p>}
      <div className={`${card} overflow-x-auto`}>
        <p className="mb-2 text-sm text-gray-500">{rows.length} sales, {mwk(data?.now.revenue)}{rows.length > 200 && " (showing latest 200, export has all)"}</p>
        <table className="w-full text-left text-sm">
          <thead><tr><th>Date</th><th>Customer</th><th>Drugs</th><th>Payment</th><th className="text-right">Amount</th></tr></thead>
          <tbody>
            {rows.slice(0, 200).map((r) => (
              <tr key={r.id} className="border-t">
                <td className="py-2 pr-3 whitespace-nowrap">{new Date(r.date).toLocaleString()}</td>
                <td className="pr-3">{r.customer}</td><td className="pr-3">{r.drugs}</td><td>{r.payment}</td>
                <td className="text-right">{mwk(r.revenue)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
