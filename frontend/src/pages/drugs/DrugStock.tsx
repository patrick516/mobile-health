import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  FlaskConical,
  AlertTriangle,
  RefreshCw,
  Plus,
  CheckCircle,
  XCircle,
  Clock,
} from "lucide-react";
import api from "../../services/api";
import { useAuthStore } from "../../store/auth.store";
import Select from "../../components/ui/Select";
import Modal from "../../components/ui/Modal";
import { useDialog } from "../../components/ui/dialog-context";

interface Drug {
  id: string;
  drugCode: string;
  nameEnglish: string;
  nameChichewa: string;
  unit: string;
  minimumThreshold: number;
  isActive: boolean;
}

interface DrugStockItem {
  id: string;
  drugId: string;
  quantityCurrent: number;
  quantityMinimum: number;
  lastRestockedAt?: string;
  drug: Drug;
  user?: {
    id: string;
    fullName?: string;
    firstName?: string;
    lastName?: string;
  };
}

interface FacilityBatch {
  id: string;
  drugName: string;
  drugNameChichewa?: string;
  quantityRemaining: number;
  expiryDate: string;
  status: string;
}

interface StockRequest {
  id: string;
  drugId: string;
  quantityRequested: number;
  status: "PENDING" | "APPROVED" | "FULFILLED" | "REJECTED";
  notes?: string;
  createdAt: string;
  drug: Drug;
  requestingUser: {
    id: string;
    firstName?: string;
    lastName?: string;
    fullName?: string;
    phoneNumber?: string;
    role?: string;
  };
  approvedBy?: {
    id: string;
    fullName?: string;
    firstName?: string;
    lastName?: string;
  };
  pharmacyQty?: number | null;
}

const personName = (u?: StockRequest["requestingUser"]) =>
  u?.fullName || `${u?.firstName || ""} ${u?.lastName || ""}`.trim() || "—";

const userLabel = (u?: {
  fullName?: string;
  firstName?: string;
  lastName?: string;
}) => u?.fullName || `${u?.firstName || ""} ${u?.lastName || ""}`.trim() || "—";

export default function DrugStock() {
  const queryClient = useQueryClient();
  const { isAdmin, user } = useAuthStore();
  const { confirm } = useDialog();
  const canHandleRequests = ["ADMIN", "NURSE", "PHARMACIST"].includes(
    user?.role || "",
  );
  const [issueRequestId, setIssueRequestId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<
    "formulary" | "stock" | "requests"
  >("stock");
  const [showAddDrug, setShowAddDrug] = useState(false);
  const [showInitKit, setShowInitKit] = useState(false);
  const [selectedCcwId, setSelectedCcwId] = useState("");
  const [kitQuantities, setKitQuantities] = useState<Record<string, number>>(
    {},
  );
  const [drugForm, setDrugForm] = useState({
    drugCode: "",
    nameEnglish: "",
    nameChichewa: "",
    unit: "tablet",
    minimumThreshold: "10",
  });
  const [formError, setFormError] = useState("");

  // Fetch all drugs in formulary
  const { data: drugs, isLoading: drugsLoading } = useQuery<Drug[]>({
    queryKey: ["drugs-formulary"],
    queryFn: () => api.get("/drugs").then((r) => r.data.data),
  });

  // Fetch stock levels
  const { data: stock, isLoading: stockLoading } = useQuery<DrugStockItem[]>({
    queryKey: ["drug-stock"],
    queryFn: () => api.get("/drugs/stock").then((r) => r.data.data),
  });

  // Fetch stock requests
  const { data: stockRequests, isLoading: requestsLoading } = useQuery<
    StockRequest[]
  >({
    queryKey: ["stock-requests"],
    queryFn: () => api.get("/drugs/requests").then((r) => r.data.data),
    enabled: canHandleRequests,
  });

  // Fetch CCW users — facility team (for issuing kits)
  const { data: ccwUsers } = useQuery({
    queryKey: ["ccw-users"],
    queryFn: () =>
      api
        .get("/admin/users", { params: { role: "CCW" } })
        .then((r) => r.data.data),
    enabled: canHandleRequests,
  });

  // Facility inventory — Issue Kit may only draw from what is actually in stock
  const { data: facilityBatches } = useQuery<FacilityBatch[]>({
    queryKey: ["pharmacy-batches-active"],
    queryFn: () =>
      api
        .get("/pharmacy/batches", { params: { status: "ACTIVE" } })
        .then((r) => r.data.data),
    enabled: canHandleRequests,
  });

  const normName = (s?: string) => (s || "").trim().toLowerCase();
  const batchAvailable: Record<string, number> = {};
  (facilityBatches || []).forEach((b) => {
    if (b.status !== "ACTIVE" || !(b.quantityRemaining > 0)) return;
    const names = new Set(
      [b.drugName, b.drugNameChichewa].filter(Boolean).map(normName),
    );
    names.forEach((k) => {
      batchAvailable[k] = (batchAvailable[k] || 0) + b.quantityRemaining;
    });
  });
  const inventoryLoaded = facilityBatches !== undefined;
  const availFor = (d: Drug) =>
    Math.max(
      batchAvailable[normName(d.nameEnglish)] || 0,
      batchAvailable[normName(d.nameChichewa)] || 0,
    );
  const issuableDrugs = (drugs || []).filter(
    (d) =>
      d.isActive &&
      (!inventoryLoaded || availFor(d) > 0 || (kitQuantities[d.id] ?? 0) > 0),
  );

  const createDrugMutation = useMutation({
    mutationFn: (data: object) => api.post("/admin/drugs", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["drugs-formulary"] });
      setShowAddDrug(false);
      setDrugForm({
        drugCode: "",
        nameEnglish: "",
        nameChichewa: "",
        unit: "tablet",
        minimumThreshold: "10",
      });
      setFormError("");
    },
    onError: (err: any) =>
      setFormError(err.response?.data?.message || "Failed to add drug."),
  });

  const requestMutation = useMutation({
    mutationFn: (drugId: string) =>
      api.post("/drugs/requests", {
        drugId,
        quantityRequested: 50,
      }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["drug-stock"] }),
  });

  const initKitMutation = useMutation({
    mutationFn: async () => {
      const promises = Object.entries(kitQuantities)
        .filter(([, qty]) => qty > 0)
        .map(([drugId, qty]) =>
          api.patch(`/drugs/stock/${drugId}`, {
            quantityCurrent: qty,
            userId: selectedCcwId,
          }),
        );
      await Promise.all(promises);
    },
    onSuccess: async () => {
      queryClient.invalidateQueries({ queryKey: ["drug-stock"] });
      queryClient.invalidateQueries({ queryKey: ["pharmacy-batches-active"] });
      if (issueRequestId) {
        try {
          await api.patch(`/drugs/requests/${issueRequestId}`, {
            status: "FULFILLED",
            dispensed: true,
          });
          queryClient.invalidateQueries({ queryKey: ["stock-requests"] });
        } catch {
          // stays APPROVED — can be marked fulfilled manually
        }
        setIssueRequestId(null);
      }
      setFormError("");
      setShowInitKit(false);
      setSelectedCcwId("");
      setKitQuantities({});
    },
    onError: (err: any) =>
      setFormError(err.response?.data?.message || "Failed to initialise kit."),
  });

  const updateRequestMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      api.patch(`/drugs/requests/${id}`, { status }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stock-requests"] });
      queryClient.invalidateQueries({ queryKey: ["drug-stock"] });
    },
  });

  const escalateMutation = useMutation({
    mutationFn: async (req: StockRequest) => {
      const staff =
        `${user?.firstName || ""} ${user?.lastName || ""}`.trim() ||
        user?.fullName ||
        "Facility staff";
      const ccw = personName(req.requestingUser);
      const note = `ESCALATED by ${staff}: pharmacy short — ${ccw} needs ${req.quantityRequested} ${req.drug.unit}s of ${req.drug.nameEnglish}`;
      await api.post("/drugs/requests", {
        drugId: req.drugId,
        quantityRequested: req.quantityRequested,
        notes: note,
      });
      await api.patch(`/drugs/requests/${req.id}`, { notes: note });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stock-requests"] });
    },
  });

  const startIssueForRequest = (req: StockRequest) => {
    setSelectedCcwId(req.requestingUser.id);
    const current =
      stock?.find(
        (s) => s.user?.id === req.requestingUser.id && s.drugId === req.drugId,
      )?.quantityCurrent ?? 0;
    setKitQuantities({ [req.drugId]: current + req.quantityRequested });
    setIssueRequestId(req.id);
    setShowInitKit(true);
    setActiveTab("stock");
  };

  const isLow = (item: DrugStockItem) =>
    item.quantityCurrent <= item.quantityMinimum;
  const lowCount = stock?.filter(isLow).length ?? 0;

  const pct = (item: DrugStockItem) =>
    Math.min(
      100,
      (item.quantityCurrent / Math.max(item.quantityMinimum * 3, 1)) * 100,
    );

  // Every formulary drug is listed — issued rows carry their CHW stock,
  // unissued ones appear with 0 so staff can see what exists and issue it.
  const stockRows: DrugStockItem[] = (() => {
    const rows = stock ?? [];
    const seen = new Set(rows.map((r) => r.drugId));
    const unissued = (drugs ?? [])
      .filter((d) => d.isActive && !seen.has(d.id))
      .map((d) => ({
        id: `formulary-${d.id}`,
        drugId: d.id,
        quantityCurrent: 0,
        quantityMinimum: d.minimumThreshold,
        drug: d,
      }));
    return [...rows, ...unissued];
  })();

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "PENDING":
        return (
          <span className="badge-yellow flex items-center gap-1">
            <Clock size={12} /> PENDING
          </span>
        );
      case "APPROVED":
        return (
          <span className="badge-blue flex items-center gap-1">
            <CheckCircle size={12} /> APPROVED
          </span>
        );
      case "FULFILLED":
        return (
          <span className="badge-green flex items-center gap-1">
            <CheckCircle size={12} /> FULFILLED
          </span>
        );
      case "REJECTED":
        return (
          <span className="badge-red flex items-center gap-1">
            <XCircle size={12} /> REJECTED
          </span>
        );
      default:
        return <span className="badge-gray">{status}</span>;
    }
  };

  const pendingCount =
    stockRequests?.filter((r) => r.status === "PENDING").length ?? 0;

  return (
    <div className="space-y-6">
      {/* Low stock alert */}
      {lowCount > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 flex items-center gap-3">
          <AlertTriangle size={18} className="text-red-600 shrink-0" />
          <p className="text-sm text-red-800 font-medium">
            {lowCount} drug{lowCount > 1 ? "s" : ""} running low
          </p>
        </div>
      )}

      {/* Tabs */}
      <div className="border-b border-gray-200">
        <nav className="flex gap-2">
          <button
            onClick={() => setActiveTab("stock")}
            className={`px-4 py-2 text-sm font-medium rounded-t-lg transition-colors ${
              activeTab === "stock"
                ? "bg-teal-700 text-white"
                : "text-gray-500 hover:text-gray-700 hover:bg-gray-100"
            }`}
          >
            Stock Levels
          </button>
          {isAdmin() && (
            <button
              onClick={() => setActiveTab("formulary")}
              className={`px-4 py-2 text-sm font-medium rounded-t-lg transition-colors ${
                activeTab === "formulary"
                  ? "bg-teal-700 text-white"
                  : "text-gray-500 hover:text-gray-700 hover:bg-gray-100"
              }`}
            >
              Drug Formulary
            </button>
          )}
          {canHandleRequests && (
            <button
              onClick={() => setActiveTab("requests")}
              className={`px-4 py-2 text-sm font-medium rounded-t-lg transition-colors flex items-center gap-2 ${
                activeTab === "requests"
                  ? "bg-teal-700 text-white"
                  : "text-gray-500 hover:text-gray-700 hover:bg-gray-100"
              }`}
            >
              Stock Requests
              {pendingCount > 0 && (
                <span className="bg-red-500 text-white text-xs px-1.5 py-0.5 rounded-full">
                  {pendingCount}
                </span>
              )}
            </button>
          )}
        </nav>
      </div>

      {/* ==================== STOCK LEVELS TAB ==================== */}
      {activeTab === "stock" && (
        <div className="card overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
            <div>
              <h2 className="font-bold text-gray-900">Current Stock Levels</h2>
              <p className="text-xs text-gray-500 mt-0.5">
                Per CHW drug kit status — formulary drugs not yet issued show as
                “Not Issued”
              </p>
            </div>
            {canHandleRequests && (
              <button
                onClick={() => {
                  setShowInitKit(!showInitKit);
                  setIssueRequestId(null);
                  setSelectedCcwId("");
                  setKitQuantities({});
                  setFormError("");
                }}
                className="btn-secondary flex items-center gap-2 text-sm"
              >
                <Plus size={15} />
                Issue Kit
              </button>
            )}
          </div>

          {/* Issue Kit Form */}
          <Modal
            open={showInitKit && canHandleRequests}
            onClose={() => {
              setShowInitKit(false);
              setSelectedCcwId("");
              setKitQuantities({});
              setIssueRequestId(null);
              setFormError("");
            }}
            title="Issue Drug Kit to CCW"
            size="lg"
          >
            <div>
              {formError && (
                <p className="text-sm text-red-600 bg-red-50 px-3 py-2 rounded-lg mb-3">
                  {formError}
                </p>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1.5">
                    Select CCW *
                  </label>
                  <Select
                    value={selectedCcwId}
                    onChange={(val) => {
                      setSelectedCcwId(val);
                      const defaults: Record<string, number> = {};
                      drugs?.forEach((d) => {
                        const avail = availFor(d);
                        if (avail > 0) {
                          defaults[d.id] = Math.min(
                            d.minimumThreshold * 2,
                            avail,
                          );
                        }
                      });
                      setKitQuantities(defaults);
                    }}
                    placeholder="Select a CCW..."
                    options={(ccwUsers || []).map((u: any) => ({
                      value: u.id,
                      label: `${userLabel(u)} — ${u.phoneNumber}`,
                    }))}
                  />
                </div>
              </div>

              {selectedCcwId && drugs && drugs.length > 0 && (
                <div>
                  <p className="text-sm font-semibold text-gray-700 mb-3">
                    Set quantities for each drug
                  </p>
                  {issuableDrugs.length === 0 && (
                    <p className="text-sm text-gray-500 bg-white border rounded-lg px-3 py-4 mb-3">
                      No drugs in facility inventory yet — receive batch stock
                      in Drug Inventory first.
                    </p>
                  )}
                  <div className="space-y-2 max-h-96 overflow-y-auto">
                    {issuableDrugs.map((drug) => (
                      <div
                        key={drug.id}
                        className="flex items-center gap-4 p-3 bg-white rounded-lg border"
                      >
                        <div className="flex-1">
                          <p className="text-sm font-medium text-gray-900">
                            {drug.nameEnglish}
                          </p>
                          <p className="text-xs text-gray-400 font-mono">
                            {drug.drugCode} · min: {drug.minimumThreshold}{" "}
                            {drug.unit}s
                          </p>
                          {inventoryLoaded &&
                            (availFor(drug) > 0 ? (
                              <p className="text-xs font-medium text-emerald-700 mt-0.5">
                                Facility stock: {availFor(drug)} {drug.unit}s
                              </p>
                            ) : (
                              <p className="text-xs font-medium text-red-500 mt-0.5">
                                Not in facility stock
                              </p>
                            ))}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            className="w-7 h-7 rounded-full bg-gray-100 border border-gray-200 flex items-center justify-center text-gray-600 hover:bg-gray-200"
                            onClick={() =>
                              setKitQuantities((p) => ({
                                ...p,
                                [drug.id]: Math.max(0, (p[drug.id] || 0) - 5),
                              }))
                            }
                          >
                            −
                          </button>
                          <span className="text-sm font-bold w-8 text-center">
                            {kitQuantities[drug.id] ?? 0}
                          </span>
                          <button
                            className="w-7 h-7 rounded-full bg-gray-100 border border-gray-200 flex items-center justify-center text-gray-600 hover:bg-gray-200"
                            onClick={() =>
                              setKitQuantities((p) => {
                                const current = p[drug.id] || 0;
                                const cap = Math.max(availFor(drug), current);
                                return {
                                  ...p,
                                  [drug.id]: Math.min(current + 5, cap),
                                };
                              })
                            }
                          >
                            +
                          </button>
                          <span className="text-xs text-gray-400 w-12">
                            {drug.unit}s
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex gap-3 mt-4">
                    <button
                      className="btn-primary"
                      onClick={() => initKitMutation.mutate()}
                      disabled={
                        initKitMutation.isPending ||
                        !selectedCcwId ||
                        !Object.values(kitQuantities).some((q) => q > 0)
                      }
                    >
                      {initKitMutation.isPending
                        ? "Issuing..."
                        : "Issue Drug Kit"}
                    </button>
                    <button
                      className="btn-secondary"
                      onClick={() => {
                        setShowInitKit(false);
                        setSelectedCcwId("");
                        setKitQuantities({});
                        setIssueRequestId(null);
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          </Modal>

          {/* Stock Levels Table */}
          <table className="w-full">
            <thead>
              <tr className="border-b border-gray-100">
                {[
                  "Drug",
                  "CHW",
                  "Stock Level",
                  "Current / Min",
                  "Status",
                  "Action",
                ].map((h) => (
                  <th
                    key={h}
                    className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {stockLoading && (
                <tr>
                  <td
                    colSpan={6}
                    className="text-center py-8 text-gray-400 text-sm"
                  >
                    Loading...
                  </td>
                </tr>
              )}
              {!stockLoading && stockRows.length === 0 && (
                <tr>
                  <td colSpan={6} className="text-center py-12">
                    <FlaskConical
                      size={36}
                      className="text-gray-200 mx-auto mb-2"
                    />
                    <p className="text-gray-400 text-sm">
                      No drugs in the formulary yet — add drugs in the Drug
                      Formulary tab.
                    </p>
                  </td>
                </tr>
              )}
              {stockRows.map((item) => {
                const low = isLow(item);
                const p = pct(item);
                return (
                  <tr
                    key={item.id}
                    className={`hover:bg-gray-50 ${low && item.user ? "bg-red-50/20" : ""}`}
                  >
                    <td className="px-4 py-3">
                      <p className="text-sm font-medium text-gray-900">
                        {item.drug.nameEnglish}
                      </p>
                      <p className="text-xs text-gray-400 font-mono">
                        {item.drug.drugCode}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-600">
                      {item.user ? (
                        userLabel(item.user)
                      ) : (
                        <span className="text-gray-400">Not issued</span>
                      )}
                    </td>
                    <td className="px-4 py-3 min-w-32">
                      <div className="w-full bg-gray-100 rounded-full h-2">
                        <div
                          className={`h-2 rounded-full ${low && item.user ? "bg-red-500" : "bg-teal-500"}`}
                          style={{ width: `${p}%` }}
                        />
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-sm font-semibold ${low && item.user ? "text-red-600" : "text-teal-700"}`}
                      >
                        {item.quantityCurrent}
                      </span>
                      <span className="text-gray-400 text-sm">
                        {" "}
                        / {item.quantityMinimum} {item.drug.unit}s
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {!item.user ? (
                        <span className="badge-gray">Not Issued</span>
                      ) : low ? (
                        <span className="badge-red">Low Stock</span>
                      ) : (
                        <span className="badge-green">Adequate</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {!item.user ? (
                        canHandleRequests && (
                          <button
                            onClick={() => {
                              setSelectedCcwId("");
                              setKitQuantities({});
                              setIssueRequestId(null);
                              setShowInitKit(true);
                            }}
                            className="btn-secondary text-xs px-3 py-1"
                          >
                            Issue Kit
                          </button>
                        )
                      ) : low ? (
                        <button
                          onClick={() => requestMutation.mutate(item.drugId)}
                          disabled={requestMutation.isPending}
                          className="flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:text-teal-900"
                        >
                          <RefreshCw size={12} />
                          Request Restock
                        </button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* ==================== DRUG FORMULARY TAB ==================== */}
      {activeTab === "formulary" && isAdmin() && (
        <div className="card overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
            <div>
              <h2 className="font-bold text-gray-900">Drug Formulary</h2>
              <p className="text-xs text-gray-500 mt-0.5">
                Master list of drugs — {drugs?.length ?? 0} drugs registered
              </p>
            </div>
            <button
              onClick={() => setShowAddDrug(!showAddDrug)}
              className="btn-primary flex items-center gap-2 text-sm"
            >
              <Plus size={15} />
              Add Drug
            </button>
          </div>

          <Modal
            open={showAddDrug}
            onClose={() => {
              setShowAddDrug(false);
              setFormError("");
            }}
            title="New Drug"
            size="lg"
          >
            <div>
              {formError && (
                <p className="text-sm text-red-600 bg-red-50 px-3 py-2 rounded-lg mb-3">
                  {formError}
                </p>
              )}
              <div className="grid grid-cols-2 gap-3 mb-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Drug Code *
                  </label>
                  <input
                    className="input text-sm uppercase"
                    placeholder="e.g. ORS"
                    value={drugForm.drugCode}
                    onChange={(e) =>
                      setDrugForm((p) => ({
                        ...p,
                        drugCode: e.target.value.toUpperCase(),
                      }))
                    }
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Unit *
                  </label>
                  <Select
                    value={drugForm.unit}
                    onChange={(val) =>
                      setDrugForm((p) => ({ ...p, unit: val }))
                    }
                    placeholder="Select unit..."
                    options={[
                      { value: "tablet", label: "tablet" },
                      { value: "capsule", label: "capsule" },
                      { value: "sachet", label: "sachet" },
                      { value: "kit", label: "kit" },
                      { value: "pack", label: "pack" },
                      { value: "bottle", label: "bottle" },
                      { value: "vial", label: "vial" },
                      { value: "ampoule", label: "ampoule" },
                    ]}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Name (English) *
                  </label>
                  <input
                    className="input text-sm"
                    placeholder="e.g. Oral Rehydration Salts"
                    value={drugForm.nameEnglish}
                    onChange={(e) =>
                      setDrugForm((p) => ({
                        ...p,
                        nameEnglish: e.target.value,
                      }))
                    }
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Name (Chichewa) *
                  </label>
                  <input
                    className="input text-sm"
                    placeholder="e.g. Mankhwala a Kupsomola"
                    value={drugForm.nameChichewa}
                    onChange={(e) =>
                      setDrugForm((p) => ({
                        ...p,
                        nameChichewa: e.target.value,
                      }))
                    }
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Minimum Threshold *
                  </label>
                  <input
                    className="input text-sm"
                    type="number"
                    placeholder="e.g. 10"
                    value={drugForm.minimumThreshold}
                    onChange={(e) =>
                      setDrugForm((p) => ({
                        ...p,
                        minimumThreshold: e.target.value,
                      }))
                    }
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  className="btn-primary text-sm"
                  onClick={() =>
                    createDrugMutation.mutate({
                      ...drugForm,
                      minimumThreshold: parseInt(drugForm.minimumThreshold),
                    })
                  }
                  disabled={
                    createDrugMutation.isPending ||
                    !drugForm.drugCode ||
                    !drugForm.nameEnglish
                  }
                >
                  {createDrugMutation.isPending ? "Adding..." : "Add Drug"}
                </button>
                <button
                  className="btn-secondary text-sm"
                  onClick={() => setShowAddDrug(false)}
                >
                  Cancel
                </button>
              </div>
            </div>
          </Modal>

          <table className="w-full">
            <thead>
              <tr className="border-b border-gray-100">
                {[
                  "Code",
                  "English Name",
                  "Chichewa Name",
                  "Unit",
                  "Min Threshold",
                  "Status",
                ].map((h) => (
                  <th
                    key={h}
                    className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {drugsLoading && (
                <tr>
                  <td
                    colSpan={6}
                    className="text-center py-8 text-gray-400 text-sm"
                  >
                    Loading...
                  </td>
                </tr>
              )}
              {!drugsLoading && drugs?.length === 0 && (
                <tr>
                  <td colSpan={6} className="text-center py-12">
                    <FlaskConical
                      size={36}
                      className="text-gray-200 mx-auto mb-2"
                    />
                    <p className="text-gray-400 text-sm">
                      No drugs in formulary yet
                    </p>
                  </td>
                </tr>
              )}
              {drugs?.map((d) => (
                <tr key={d.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3">
                    <span className="font-mono text-sm font-bold text-teal-700">
                      {d.drugCode}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-sm font-medium text-gray-900">
                    {d.nameEnglish}
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-500">
                    {d.nameChichewa}
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-600">{d.unit}</td>
                  <td className="px-4 py-3 text-sm text-gray-600">
                    {d.minimumThreshold}
                  </td>
                  <td className="px-4 py-3">
                    <span className={d.isActive ? "badge-green" : "badge-gray"}>
                      {d.isActive ? "Active" : "Inactive"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ==================== STOCK REQUESTS TAB ==================== */}
      {activeTab === "requests" && canHandleRequests && (
        <div className="card overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100">
            <h2 className="font-bold text-gray-900">Stock Requests</h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Manage restock requests from CCWs
            </p>
          </div>

          <table className="w-full">
            <thead>
              <tr className="border-b border-gray-100">
                {[
                  "Requested By",
                  "Drug",
                  "Quantity",
                  "Pharmacy",
                  "Requested On",
                  "Status",
                  "Action",
                ].map((h) => (
                  <th
                    key={h}
                    className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {requestsLoading && (
                <tr>
                  <td
                    colSpan={7}
                    className="text-center py-8 text-gray-400 text-sm"
                  >
                    Loading...
                  </td>
                </tr>
              )}
              {!requestsLoading && stockRequests?.length === 0 && (
                <tr>
                  <td colSpan={7} className="text-center py-12">
                    <CheckCircle
                      size={36}
                      className="text-gray-200 mx-auto mb-2"
                    />
                    <p className="text-gray-400 text-sm">
                      No stock requests yet
                    </p>
                  </td>
                </tr>
              )}
              {stockRequests?.map((req) => (
                <tr key={req.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3">
                    <p className="text-sm font-medium text-gray-900">
                      {personName(req.requestingUser)}
                    </p>
                    <p className="text-xs text-gray-400">
                      {req.requestingUser.phoneNumber}
                      {req.requestingUser.role
                        ? ` · ${req.requestingUser.role}`
                        : ""}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="text-sm font-medium text-gray-900">
                      {req.drug.nameEnglish}
                    </p>
                    <p className="text-xs text-gray-400 font-mono">
                      {req.drug.drugCode}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    <span className="text-sm font-semibold text-gray-900">
                      {req.quantityRequested}
                    </span>
                    <span className="text-xs text-gray-400">
                      {" "}
                      {req.drug.unit}s
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {req.pharmacyQty == null ? (
                      <span className="text-xs text-gray-400">—</span>
                    ) : (
                      <>
                        <span
                          className={`text-sm font-semibold ${
                            req.pharmacyQty >= req.quantityRequested
                              ? "text-green-600"
                              : "text-red-600"
                          }`}
                        >
                          {req.pharmacyQty}
                        </span>
                        <span className="text-xs text-gray-400">
                          {" "}
                          {req.drug.unit}s
                        </span>
                        {req.pharmacyQty < req.quantityRequested && (
                          <p className="text-xs text-red-500 mt-0.5">
                            Short — escalate
                          </p>
                        )}
                      </>
                    )}
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-500">
                    {new Date(req.createdAt).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3">
                    {getStatusBadge(req.status)}
                    {req.notes?.startsWith("ESCALATED") && (
                      <span
                        className="badge-yellow mt-1 inline-block"
                        title={req.notes}
                      >
                        ESCALATED
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {req.status === "PENDING" && (
                      <div className="flex gap-2">
                        <button
                          onClick={() =>
                            updateRequestMutation.mutate({
                              id: req.id,
                              status: "APPROVED",
                            })
                          }
                          className="btn-success text-xs px-3 py-1"
                          disabled={updateRequestMutation.isPending}
                        >
                          Approve
                        </button>
                        <button
                          onClick={() =>
                            updateRequestMutation.mutate({
                              id: req.id,
                              status: "REJECTED",
                            })
                          }
                          className="btn-danger text-xs px-3 py-1"
                          disabled={updateRequestMutation.isPending}
                        >
                          Reject
                        </button>
                        <button
                          onClick={async () => {
                            const confirmed = await confirm({
                              title: "Escalate short supply?",
                              message: `Pharmacy is short for ${req.drug.nameEnglish}. Raise a supply request and mark this one as escalated?`,
                              confirmLabel: "Escalate",
                              variant: "danger",
                            });
                            if (confirmed) {
                              escalateMutation.mutate(req);
                            }
                          }}
                          className="btn-secondary text-xs px-3 py-1"
                          disabled={escalateMutation.isPending}
                        >
                          Escalate
                        </button>
                      </div>
                    )}
                    {req.status === "APPROVED" && (
                      <div className="flex gap-2">
                        {req.requestingUser.role === "CCW" && (
                          <button
                            onClick={() => startIssueForRequest(req)}
                            className="btn-secondary text-xs px-3 py-1"
                          >
                            Issue Kit
                          </button>
                        )}
                        <button
                          onClick={() =>
                            updateRequestMutation.mutate({
                              id: req.id,
                              status: "FULFILLED",
                            })
                          }
                          className="btn-primary text-xs px-3 py-1"
                          disabled={updateRequestMutation.isPending}
                        >
                          {req.requestingUser.role === "CCW"
                            ? "Dispense to CCW"
                            : "Mark Fulfilled"}
                        </button>
                      </div>
                    )}
                    {req.status === "FULFILLED" && (
                      <span className="text-xs text-green-600">
                        ✓ Completed
                      </span>
                    )}
                    {req.status === "REJECTED" && (
                      <span className="text-xs text-red-600">✗ Rejected</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
