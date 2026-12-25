#!/usr/bin/env bash
# Run from the mob-health folder. Safe to run again.
set -euo pipefail
cd frontend
npm install jspdf@4 jspdf-autotable@5

cat > src/pages/shop/PdfButton.tsx <<'EOF'
import { useState } from "react";
import api from "../../services/api";
import { useAuthStore } from "../../store/auth.store";
import { mwk, btn } from "./shared";

const TEAL: [number, number, number] = [15, 118, 110];
const get = (url: string) => api.get(url).then((r) => r.data.data);

const loadLogo = () => new Promise<string | null>((done) => {
  const img = new Image();
  img.onload = () => {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    c.getContext("2d")!.drawImage(img, 0, 0, 256, 256);
    done(c.toDataURL("image/png"));
  };
  img.onerror = () => done(null);
  img.src = "/images/logo.png";
});

export default function PdfButton({ data, filters }: { data: any; filters: any }) {
  const user: any = useAuthStore((s) => s.user);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const make = async () => {
    setBusy(true); setFailed(false);
    try {
      const [{ jsPDF }, { default: autoTable }, products, alerts, logo] = await Promise.all([
        import("jspdf"), import("jspdf-autotable"), get("/shop/products"), get("/pharmacy/alerts"), loadLogo()]);
      const doc = new jsPDF();
      let y = 44;
      doc.setFillColor(...TEAL).rect(0, 0, 210, 34, "F");
      if (logo) {
        doc.setFillColor(255, 255, 255).roundedRect(12, 6, 22, 22, 3, 3, "F");
        doc.addImage(logo, "PNG", 13, 7, 20, 20);
      }
      doc.setTextColor(255).setFont("helvetica", "bold").setFontSize(18).text(user?.facility?.name || "Pharmacy", 40, 16);
      doc.setFont("helvetica", "normal").setFontSize(10).text("MobileHealth Malawi - Pharmacy Sales Report", 40, 23);
      doc.text(`${data.from} to ${data.to}`, 198, 16, { align: "right" });
      doc.text(`Generated ${new Date().toLocaleString()}`, 198, 23, { align: "right" });
      const applied = [filters.payment && `Payment: ${filters.payment.replace("_", " ")}`, filters.q && `Drug: ${filters.q}`].filter(Boolean).join("   ");
      if (applied) { doc.setTextColor(90).setFontSize(9).text(`Filtered by ${applied}`, 12, 40); y = 46; }

      // Summary cards
      const cards = [["Revenue", "revenue"], ["Gross profit", "profit"], ["Sales", "sales"], ["Units sold", "units"]];
      cards.forEach(([label, key], i) => {
        const x = 12 + i * 47;
        const now = data.now[key], was = data.before[key];
        doc.setFillColor(240, 253, 250).roundedRect(x, y, 44, 23, 2, 2, "F");
        doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(100).text(label, x + 3, y + 6);
        doc.setFont("helvetica", "bold").setFontSize(12).setTextColor(20)
          .text(key === "revenue" || key === "profit" ? mwk(now) : String(now), x + 3, y + 13);
        if (was > 0) {
          const p = Math.round(((now - was) / was) * 100);
          doc.setFont("helvetica", "normal").setFontSize(7).setTextColor(p < 0 ? 200 : 15, p < 0 ? 40 : 118, p < 0 ? 40 : 110)
            .text(`${p >= 0 ? "+" : ""}${p}% vs previous period`, x + 3, y + 19);
        }
      });
      y += 33;

      // Trend chart
      doc.setFont("helvetica", "bold").setFontSize(12).setTextColor(20).text(`Revenue (green) and profit (orange) by ${data.group}`, 12, y);
      const max = Math.max(1, ...data.series.map((s: any) => s.revenue));
      const step = 186 / Math.max(data.series.length, 1), base = y + 44;
      data.series.forEach((s: any, i: number) => {
        const x = 12 + i * step, h = (s.revenue / max) * 36, p = (Math.max(s.profit, 0) / max) * 36;
        if (h > 0) doc.setFillColor(...TEAL).rect(x, base - h, step * 0.45, h, "F");
        if (p > 0) doc.setFillColor(217, 119, 6).rect(x + step * 0.45, base - p, step * 0.35, p, "F");
        if (i % Math.ceil(data.series.length / 8) === 0)
          doc.setFont("helvetica", "normal").setFontSize(6).setTextColor(100).text(s.period, x, base + 4);
      });
      doc.setDrawColor(200).line(12, base, 198, base);
      doc.setFontSize(7).setTextColor(100).text(`Highest: ${mwk(max)}`, 198, y, { align: "right" });
      y = base + 12;

      const table = (title: string, head: string[], body: any[][]) => {
        if (y > 255) { doc.addPage(); y = 18; }
        doc.setFont("helvetica", "bold").setFontSize(12).setTextColor(20).text(title, 12, y);
        autoTable(doc, {
          startY: y + 3, head: [head], body: body.length ? body : [["Nothing to show", ...head.slice(1).map(() => "")]],
          margin: { left: 12, right: 12 }, styles: { fontSize: 8 }, headStyles: { fillColor: TEAL },
          alternateRowStyles: { fillColor: [245, 247, 248] },
        });
        y = (doc as any).lastAutoTable.finalY + 10;
      };

      table("Drugs sold", ["Drug", "Units", "Revenue", "Profit"],
        data.drugs.map((d: any) => [d.name, d.units, mwk(d.revenue), mwk(d.profit)]));
      table("Payment methods", ["Method", "Revenue"], data.payments.map((p: any) => [p.method, mwk(p.revenue)]));
      const value = products.reduce((s: number, p: any) => s + p.stock * p.sellingPrice, 0);
      table(`Stock today - value at selling price ${mwk(value)}`, ["Drug", "In stock", "Warn at", "Price", "Status"],
        products.map((p: any) => [p.name, `${p.stock} ${p.unit}`, p.reorderLevel, mwk(p.sellingPrice), !p.stock ? "OUT" : p.low ? "LOW" : "OK"]));
      table("Expiring soon", ["Drug", "Batch", "Quantity", "Expiry date"],
        (alerts?.expiring ?? []).map((b: any) => [b.drugName, b.batchNumber, b.quantityRemaining, new Date(b.expiryDate).toLocaleDateString("en-GB")]));
      table("Sales", ["Date", "Customer", "Drugs", "Payment", "Amount"],
        data.rows.map((r: any) => [new Date(r.date).toLocaleString("en-GB"), r.customer, r.drugs, r.payment, mwk(r.revenue)]));

      const pages = doc.getNumberOfPages();
      for (let i = 1; i <= pages; i++) {
        doc.setPage(i);
        doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(130)
          .text("Confidential - MobileHealth Malawi", 12, 290).text(`Page ${i} of ${pages}`, 198, 290, { align: "right" });
      }
      doc.save(`pharmacy_report_${data.from}_to_${data.to}.pdf`);
    } catch (e) {
      console.error(e);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <span>
      <button className={btn} disabled={!data || busy} onClick={make}>{busy ? "Preparing..." : "Download PDF report"}</button>
      {failed && <span className="ml-2 text-sm text-red-600">Could not create the PDF.</span>}
    </span>
  );
}
EOF

cat > patch.cjs <<'EOF'
const fs = require("fs");
const edit = (name, done, swaps) => {
  const file = `src/pages/shop/${name}.tsx`;
  let s = fs.readFileSync(file, "utf8");
  if (s.includes(done)) return;
  for (const [find, make] of swaps) {
    if (!(typeof find === "string" ? s.includes(find) : find.test(s))) throw new Error(`Could not find an insert point in ${file}`);
    s = s.replace(find, make);
  }
  fs.writeFileSync(file, s);
};
const imp = [/import \{ useReport \} from .*\n/, (m) => m + 'import PdfButton from "./PdfButton";\n'];
const use = ["const { data, error, bar } = useReport();", () => "const { data, error, bar, filters } = useReport();"];
edit("Filters", "filters: f", [["return { ...query, bar };", () => "return { ...query, bar, filters: f };"]]);
edit("SalesDashboard", "PdfButton", [imp, use, [/<h1 [^>]*>Sales Dashboard<\/h1>/, (m) =>
  `<div className="flex items-center justify-between gap-3">\n        ${m}\n        <PdfButton data={data} filters={filters} />\n      </div>`]]);
edit("History", "PdfButton", [imp, use, [/<button className=\{btn\} disabled=\{!rows\.length\}[^\n]*<\/button>/, (m) =>
  `<div className="flex flex-wrap gap-2">\n          <PdfButton data={data} filters={filters} />\n          ${m}\n        </div>`]]);
EOF
node patch.cjs
rm patch.cjs
npm run build
echo "DONE."
