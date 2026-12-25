import DropSelect from "../../components/shadcn/native-select";
import Modal from "../../components/ui/Modal";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Truck, Plus } from "lucide-react";
import api from "../../services/api";

const SUPPLIER_TYPES = ["CMST", "NGO", "PRIVATE", "DONATION"];

type Supplier = {
  id: string;
  name: string;
  type: string;
  contactName?: string;
  phone?: string;
  email?: string;
  facilityId?: string | null;
  facility?: { name: string } | null;
};

export default function Suppliers() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    name: "",
    type: "",
    contactName: "",
    phone: "",
    email: "",
  });
  const [error, setError] = useState("");

  const { data: suppliers } = useQuery<Supplier[]>({
    queryKey: ["suppliers"],
    queryFn: () => api.get("/pharmacy/suppliers").then((r) => r.data.data),
  });

  const mutation = useMutation({
    mutationFn: (data: object) => api.post("/pharmacy/suppliers", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["suppliers"] });
      setForm({ name: "", type: "", contactName: "", phone: "", email: "" });
      setError("");
      setOpen(false);
    },
    onError: (err: any) =>
      setError(err.response?.data?.message || "Failed to create supplier."),
  });

  const close = () => {
    setError("");
    setOpen(false);
  };

  return (
    <div className="card p-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Truck size={20} className="text-teal-700" />
          <h2 className="font-bold text-gray-900">Suppliers</h2>
        </div>
        <button className="btn-primary flex items-center gap-2" onClick={() => setOpen(true)}>
          <Plus size={16} />
          Add Supplier
        </button>
      </div>

      <div className="space-y-3">
        {suppliers?.map((s) => (
          <div key={s.id} className="flex items-start justify-between gap-3 rounded-lg bg-gray-50 p-3">
            <div>
              <p className="text-sm font-medium text-gray-900">{s.name}</p>
              {s.contactName && <p className="text-xs text-gray-500">{s.contactName}</p>}
              {s.phone && <p className="text-xs text-gray-500">{s.phone}</p>}
              {s.email && <p className="text-xs text-gray-500">{s.email}</p>}
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <span className="rounded-full bg-teal-100 px-2 py-0.5 text-xs font-semibold text-teal-700">
                {s.type}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                  s.facilityId ? "bg-blue-100 text-blue-700" : "bg-amber-100 text-amber-700"
                }`}
              >
                {s.facilityId ? "Local" : "Global"}
              </span>
            </div>
          </div>
        ))}
        {suppliers?.length === 0 && (
          <p className="py-8 text-center text-sm text-gray-400">No suppliers added yet</p>
        )}
      </div>

      <Modal open={open} onClose={close} title="Add Supplier">
        <div className="space-y-3">
          {error && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>
          )}
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-gray-700">Supplier Type</label>
            <DropSelect
              className="input"
              value={form.type}
              onChange={(e) => setForm((p) => ({ ...p, type: e.target.value }))}
            >
              <option value="">Select type...</option>
              {SUPPLIER_TYPES.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </DropSelect>
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-gray-700">Supplier Name</label>
            <input
              className="input"
              placeholder="e.g. Central Medical Stores Trust"
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-gray-700">Contact Name</label>
            <input
              className="input"
              placeholder="Contact person"
              value={form.contactName}
              onChange={(e) => setForm((p) => ({ ...p, contactName: e.target.value }))}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-gray-700">Phone</label>
            <input
              className="input"
              placeholder="+265..."
              value={form.phone}
              onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-semibold text-gray-700">Email</label>
            <input
              className="input"
              type="email"
              placeholder="supplier@example.com"
              value={form.email}
              onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
            />
          </div>
          <button
            className="btn-primary flex w-full items-center justify-center gap-2"
            onClick={() => mutation.mutate(form)}
            disabled={mutation.isPending || !form.name || !form.type}
          >
            {mutation.isPending ? "Saving..." : "Add Supplier"}
          </button>
        </div>
      </Modal>
    </div>
  );
}
