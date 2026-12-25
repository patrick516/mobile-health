import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PackagePlus } from "lucide-react";
import api from "../../services/api";
import Modal from "../../components/ui/Modal";
import Select from "../../components/shadcn/select";
import DropSelect from "../../components/shadcn/native-select";
import DateField from "../../components/shadcn/date-field";
import SupplierField from "./SupplierField";
import Inventory from "./Inventory";
import { get, err, input, btn } from "./shared";

const CATEGORIES = ["Antibiotics", "Antimalarials", "Analgesics", "Antihypertensives", "Antiretrovirals",
  "Vitamins & Supplements", "Vaccines", "Fluids", "Antifungals", "Antiparasitics", "Contraceptives", "Other"];
const UNITS = ["Tablets", "Capsules", "Vials", "Sachets", "Bottles", "Ampoules", "Tubes"];

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <div>
    <span className="mb-1 block text-xs text-gray-600">{label}</span>
    {children}
  </div>
);
const list = (name: string, items: string[]) => (
  <DropSelect name={name} defaultValue="" className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm">
    <option value="">Select...</option>
    {items.map((v) => <option key={v} value={v}>{v}</option>)}
  </DropSelect>
);

export default function Stock() {
  const qc = useQueryClient();
  const { data: products = [] } = useQuery<any[]>({ queryKey: ["shop-products"], queryFn: get("/shop/products") });
  const [open, setOpen] = useState(false);
  const [productId, setProduct] = useState("");

  const save = useMutation({
    mutationFn: (body: any) => api.post("/pharmacy/batches", body),
    onSuccess: () => { qc.invalidateQueries(); setOpen(false); },
  });
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    save.mutate({ ...Object.fromEntries(new FormData(e.currentTarget)), productId: productId || undefined });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-bold">Drugs &amp; Stock</h1>
        <button className={btn} onClick={() => { save.reset(); setProduct(""); setOpen(true); }}>
          <PackagePlus size={15} className="mr-1 inline" />Add drug / stock
        </button>
      </div>

      <Inventory products={products} />

      <Modal open={open} onClose={() => setOpen(false)} title="Add drug / stock" size="lg">
        <form onSubmit={submit} className="max-h-[70vh] space-y-3 overflow-y-auto p-1">
          <Field label="Drug">
            <Select value={productId} onChange={setProduct}
              options={[{ value: "", label: "New drug" }, ...products.map((p) => ({ value: p.id, label: p.name }))]} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            {!productId && <>
              <Field label="Name and strength"><input name="drugName" required className={input} /></Field>
              <Field label="Name in Chichewa (optional)"><input name="drugNameChichewa" className={input} /></Field>
              <Field label="Category">{list("category", CATEGORIES)}</Field>
              <Field label="Unit">{list("unit", UNITS)}</Field>
              <Field label="Warn me when stock reaches"><input name="reorderLevel" type="number" min="0" className={input} /></Field>
            </>}
            <Field label={productId ? "New selling price (optional)" : "Selling price per unit (MWK)"}>
              <input name="sellingPrice" type="number" step="any" min="0" required={!productId} className={input} />
            </Field>
            <Field label="Cost price per unit (MWK)"><input name="costPrice" type="number" step="any" min="0" required className={input} /></Field>
            <Field label="Quantity (units)"><input name="quantityReceived" type="number" min="1" required className={input} /></Field>
            <Field label="Batch number"><input name="batchNumber" required className={input} /></Field>
            <Field label="Supplier (optional)"><SupplierField /></Field>
            <Field label="Manufacture date (optional)"><DateField name="manufactureDate" /></Field>
            <Field label="Expiry date"><DateField name="expiryDate" /></Field>
          </div>
          <Field label="Notes (optional)"><input name="notes" className={input} /></Field>
          <button className={btn} disabled={save.isPending}>{save.isPending ? "Saving..." : "Save"}</button>
          {save.error && <p className="text-sm text-red-600">{err(save.error)}</p>}
        </form>
      </Modal>
    </div>
  );
}
