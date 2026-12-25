import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Select from "../../components/shadcn/select";
import { get } from "./shared";

export default function SupplierField() {
  const [id, setId] = useState("");
  const { data = [] } = useQuery({ queryKey: ["shop-suppliers"], queryFn: get("/pharmacy/suppliers") });
  return (
    <>
      <input type="hidden" name="supplierId" value={id} />
      <Select value={id} onChange={setId} placeholder="Supplier (optional)"
        options={[{ value: "", label: "No supplier" }, ...data.map((s: any) => ({ value: s.id, label: s.name }))]} />
    </>
  );
}
