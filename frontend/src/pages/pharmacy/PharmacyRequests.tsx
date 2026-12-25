import DropSelect from "../../components/shadcn/native-select";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ClipboardList,
  Plus,
  Stethoscope,
  PackageCheck,
  CheckCircle2,
  XCircle,
  Clock,
} from "lucide-react";
import api from "../../services/api";
import Select from "../../components/ui/Select";
import { useAuthStore } from "../../store/auth.store";
import WalkInEncounter from "../../components/encounters/WalkInEncounter";
import { useDialog } from "../../components/ui/dialog-context";

const STATUS_COLORS: Record<string, string> = {
  PENDING: "bg-amber-100 text-amber-800",
  FULFILLED: "bg-green-100 text-green-700",
  PARTIALLY_FULFILLED: "bg-blue-100 text-blue-700",
  REJECTED: "bg-red-100 text-red-700",
};

const STATUS_OPTIONS = [
  { value: "ALL", label: "All prescriptions" },
  { value: "PENDING", label: "Waiting for pharmacy" },
  { value: "PARTIALLY_FULFILLED", label: "Partly dispensed" },
  { value: "FULFILLED", label: "Dispensed" },
  { value: "REJECTED", label: "Rejected" },
];

/**
 * The three stages every prescription moves through:
 *   1. CLINIC   — nurse diagnoses and prescribes   → PENDING
 *   2. PHARMACY — pharmacist starts handing over   → PARTIALLY_FULFILLED
 *   3. RECORD   — all lines given, referral closed → FULFILLED
 * REJECTED is the branch back to the prescriber.
 */
const STAGES = [
  { key: "PENDING", label: "Clinic · prescribed", icon: Stethoscope },
  { key: "PARTIALLY_FULFILLED", label: "Pharmacy · dispensing", icon: PackageCheck },
  { key: "FULFILLED", label: "Record · dispensed", icon: CheckCircle2 },
];

function StageRail({ status }: { status: string }) {
  const activeIdx =
    status === "FULFILLED"
      ? 3
      : status === "PARTIALLY_FULFILLED"
        ? 2
        : status === "REJECTED"
          ? -1
          : 1;

  if (status === "REJECTED") {
    return (
      <div className="flex items-center gap-2 text-red-600">
        <XCircle size={15} />
        <span className="text-[11px] font-semibold uppercase tracking-wide">
          Rejected — back to prescriber
        </span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1 w-full max-w-md">
      {STAGES.map((st, i) => {
        const current = i === activeIdx - 1 || (i === 0 && activeIdx === 1);
        const reached = i <= activeIdx - 1;
        return (
          <div key={st.key} className="flex items-center flex-1 last:flex-none">
            <div className="flex items-center gap-1.5">
              <div
                className={`w-5 h-5 rounded-full flex items-center justify-center ${
                  reached || current
                    ? "bg-teal-700 text-white"
                    : "bg-gray-200 text-gray-400"
                }`}
              >
                {reached ? (
                  <CheckCircle2 size={12} />
                ) : (
                  <span className="text-[10px] font-bold">{i + 1}</span>
                )}
              </div>
              <span
                className={`text-[11px] whitespace-nowrap hidden sm:inline ${
                  reached || current ? "text-gray-800 font-medium" : "text-gray-400"
                }`}
              >
                {st.label}
              </span>
            </div>
            {i < STAGES.length - 1 && (
              <div
                className={`flex-1 h-px mx-2 ${
                  i < activeIdx - 1 ? "bg-teal-600" : "bg-gray-200"
                }`}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

/** One prescription line with the actual directions a patient follows. */
function RxLine({ item }: { item: any }) {
  const directions = [item.dosage, item.frequency, item.duration]
    .filter(Boolean)
    .join(" · ");
  const given = item.quantityFulfilled || 0;
  const total = item.quantityRequested || 0;
  const pct = total > 0 ? Math.round((given / total) * 100) : 0;

  return (
    <div className="py-1.5 border-b border-gray-50 last:border-0">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-gray-800 font-medium">{item.drugName}</p>
          {directions ? (
            <p className="text-xs text-teal-700">{directions}</p>
          ) : item.notes ? (
            <p className="text-xs text-gray-400">{item.notes}</p>
          ) : null}
        </div>
        <div className="text-right shrink-0">
          <p className="text-sm font-semibold text-gray-700">
            {given}/{total}
          </p>
          <div className="w-16 h-1.5 bg-gray-100 rounded-full mt-1 ml-auto overflow-hidden">
            <div
              className={`h-full rounded-full ${
                pct >= 100 ? "bg-green-500" : "bg-teal-600"
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function PharmacyRequests() {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const { alert, confirm } = useDialog();

  const canFulfill = ["SUPER_ADMIN", "ADMIN", "NURSE", "PHARMACIST"].includes(
    user?.role || "",
  );
  const canReject = ["SUPER_ADMIN", "ADMIN", "PHARMACIST"].includes(
    user?.role || "",
  );
  const canCreateRequest = [
    "NURSE",
    "ADMIN",
    "DISTRICT_OFFICER",
    "SUPER_ADMIN",
  ].includes(user?.role || "");
  const isOpenable = (r: any) =>
    canFulfill &&
    (r.status === "PENDING" || r.status === "PARTIALLY_FULFILLED");

  const [filter, setFilter] = useState("PENDING");
  const [selected, setSelected] = useState<any>(null);
  const [fulfillData, setFulfillData] = useState<Record<string, string>>({});
  const [substitute, setSubstitute] = useState<Record<string, string>>({});
  const [showForm, setShowForm] = useState(false);

  const { data: requests, isLoading } = useQuery({
    queryKey: ["pharmacy-requests", filter],
    queryFn: () =>
      api
        .get("/pharmacy/requests", {
          params: filter !== "ALL" ? { status: filter } : {},
        })
        .then((r) => r.data.data),
    refetchInterval: 5000, // new prescriptions appear within seconds
  });

  // Pipeline counts, always visible regardless of the filter
  const { data: allRequests } = useQuery({
    queryKey: ["pharmacy-requests", "ALL"],
    queryFn: () =>
      api.get("/pharmacy/requests").then((r) => r.data.data),
    refetchInterval: 10000,
  });
  const counts = (allRequests || []).reduce((acc: any, r: any) => {
    acc[r.status] = (acc[r.status] || 0) + 1;
    return acc;
  }, {});

  // In-date stock at this facility — shown while fulfilling so the
  // pharmacist can see what is actually available before dispensing
  const { data: stockBatches } = useQuery<any[]>({
    queryKey: ["pharmacy-batches-active"],
    queryFn: () =>
      api
        .get("/pharmacy/batches", { params: { status: "ACTIVE" } })
        .then((r) => r.data.data),
    enabled: !!selected,
  });

  const availableStock: Record<
    string,
    { total: number; unit: string; earliest: string | null }
  > = {};
  (stockBatches || []).forEach((b: any) => {
    if (new Date(b.expiryDate) <= new Date() || b.quantityRemaining <= 0)
      return;
    const entry = availableStock[b.drugName] || {
      total: 0,
      unit: b.unit,
      earliest: null,
    };
    entry.total += b.quantityRemaining;
    if (!entry.earliest || new Date(b.expiryDate) < new Date(entry.earliest)) {
      entry.earliest = b.expiryDate;
    }
    availableStock[b.drugName] = entry;
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["pharmacy-requests"] });
    queryClient.invalidateQueries({ queryKey: ["pharmacy-requests-pending"] });
    queryClient.invalidateQueries({ queryKey: ["pharmacy-batches"] });
    queryClient.invalidateQueries({ queryKey: ["pharmacy-batches-active"] });
    queryClient.invalidateQueries({ queryKey: ["pharmacy-alerts"] });
    queryClient.invalidateQueries({ queryKey: ["pharmacy-analytics"] });
    queryClient.invalidateQueries({ queryKey: ["referrals"] });
  };

  const fulfillMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) =>
      api.patch(`/pharmacy/requests/${id}/fulfill`, data),
    onSuccess: () => {
      invalidate();
      setSelected(null);
      setFulfillData({});
      setSubstitute({});
    },
    onError: (err: any) => {
      alert({
        title: "Could not dispense",
        message:
          err.response?.data?.message ||
          "Something went wrong. Please try again.",
        variant: "danger",
      });
    },
  });

  const rejectMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api.patch(`/pharmacy/requests/${id}/reject`, { reason }),
    onSuccess: () => {
      invalidate();
      setSelected(null);
    },
    onError: (err: any) => {
      alert({
        title: "Could not reject",
        message: err.response?.data?.message || "Something went wrong.",
        variant: "danger",
      });
    },
  });

  const handleFulfill = () => {
    if (!selected) return;
    const fulfilledItems = selected.items.map((item: any) => {
      const chosen = stockMatch(substitute[item.id] || item.drugName);
      const qty = parseInt(fulfillData[item.id] || "0");
      return {
        itemId: item.id,
        quantityFulfilled: qty,
        ...(chosen && chosen !== item.drugName ? { drugName: chosen } : {}),
      };
    });
    fulfillMutation.mutate({ id: selected.id, data: { fulfilledItems } });
  };

  const handleReject = async () => {
    if (!selected) return;
    const ok = await confirm({
      title: "Reject this prescription?",
      message:
        "The prescriber will see your reason and can revise it. Nothing is dispensed.",
      variant: "danger",
    });
    if (!ok) return;
    // Simple prompt-free reason: use a default the prescriber can act on
    rejectMutation.mutate({
      id: selected.id,
      reason: "Reviewed at dispensing window — please revise and resubmit.",
    });
  };

  const openFulfill = (r: any) => {
    setSelected(r);
    const init: Record<string, string> = {};
    const subs: Record<string, string> = {};
    (r.items || []).forEach((i: any) => {
      const remaining = Math.max(
        0,
        (i.quantityRequested || 0) - (i.quantityFulfilled || 0),
      );
      init[i.id] = String(remaining || i.quantityRequested || 0);
      subs[i.id] = i.drugName;
    });
    setFulfillData(init);
    setSubstitute(subs);
  };

  const stockMatch = (name: string) => {
    if (!name) return name;
    if (availableStock[name]) return name;
    return (
      Object.keys(availableStock).find(
        (n) => n.toLowerCase() === name.toLowerCase(),
      ) || name
    );
  };

  const turnaround = (r: any) => {
    if (!r.prescribedAt || !r.fulfilledAt) return null;
    const h =
      (new Date(r.fulfilledAt).getTime() -
        new Date(r.prescribedAt).getTime()) /
      (1000 * 60 * 60);
    return h < 1 ? `${Math.round(h * 60)} min` : `${Math.round(h * 10) / 10} h`;
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <ClipboardList size={20} className="text-teal-700" />
          <div>
            <h1 className="text-xl font-bold text-gray-900">Prescriptions</h1>
            <p className="text-sm text-gray-500">
              Clinic prescribes → pharmacy dispenses → record closes the loop.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          {canCreateRequest && (
            <button
              onClick={() => setShowForm(true)}
              className="btn-primary flex items-center gap-2"
            >
              <Plus size={16} /> New Walk-in Encounter
            </button>
          )}

          <div className="w-64">
            <Select
              value={filter}
              onChange={setFilter}
              placeholder="Filter by stage..."
              options={STATUS_OPTIONS}
            />
          </div>
        </div>
      </div>

      {/* Pipeline summary — the stage counts at a glance */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          {
            label: "Waiting for pharmacy",
            value: counts.PENDING || 0,
            tone: "bg-amber-50 text-amber-800 border-amber-100",
          },
          {
            label: "Partly dispensed",
            value: counts.PARTIALLY_FULFILLED || 0,
            tone: "bg-blue-50 text-blue-800 border-blue-100",
          },
          {
            label: "Dispensed",
            value: counts.FULFILLED || 0,
            tone: "bg-green-50 text-green-800 border-green-100",
          },
          {
            label: "Rejected",
            value: counts.REJECTED || 0,
            tone: "bg-red-50 text-red-800 border-red-100",
          },
        ].map((c) => (
          <button
            key={c.label}
            onClick={() =>
              setFilter(
                c.label === "Waiting for pharmacy"
                  ? "PENDING"
                  : c.label === "Partly dispensed"
                    ? "PARTIALLY_FULFILLED"
                    : c.label === "Dispensed"
                      ? "FULFILLED"
                      : "REJECTED",
              )
            }
            className={`card p-4 text-left border ${c.tone} hover:shadow-md transition-shadow`}
          >
            <p className="text-2xl font-bold">{c.value}</p>
            <p className="text-xs font-medium mt-1">{c.label}</p>
          </button>
        ))}
      </div>

      <WalkInEncounter open={showForm} onClose={() => setShowForm(false)} />

      {isLoading && (
        <p className="text-sm text-gray-400 text-center py-8">Loading...</p>
      )}

      <div className="space-y-3">
        {requests?.map((r: any) => (
          <div
            key={r.id}
            className={`card p-4 ${
              isOpenable(r) ? "cursor-pointer hover:border-teal-300" : ""
            }`}
            onClick={() => isOpenable(r) && openFulfill(r)}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-semibold text-gray-900">{r.patientName}</p>
                  {r.patientAge != null && (
                    <span className="text-xs text-gray-400">
                      {r.patientAge} yrs
                    </span>
                  )}
                  <span
                    className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${STATUS_COLORS[r.status]}`}
                  >
                    {r.status.replace("_", " ")}
                  </span>
                  {turnaround(r) && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-gray-400">
                      <Clock size={11} /> {turnaround(r)}
                    </span>
                  )}
                </div>

                {r.diagnosis && (
                  <p className="text-sm text-gray-600 mt-1">
                    <span className="text-gray-400">Dx:</span> {r.diagnosis}
                  </p>
                )}

                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                  {r.referralId ? (
                    <span className="text-teal-700">
                      Referred
                      {r.referral?.reason ? ` · ${r.referral.reason}` : ""}
                      {r.referral?.destinationFacility?.name
                        ? ` → ${r.referral.destinationFacility.name}`
                        : ""}
                    </span>
                  ) : (
                    <span className="text-gray-400">Walk-in encounter</span>
                  )}
                  <span className="text-gray-400">
                    Rx by {r.requestedBy?.firstName} {r.requestedBy?.lastName} ·{" "}
                    {new Date(r.createdAt).toLocaleDateString()}
                  </span>
                  {r.fulfilledBy && (
                    <span className="text-gray-400">
                      Handed over by {r.fulfilledBy.firstName}{" "}
                      {r.fulfilledBy.lastName}
                    </span>
                  )}
                </div>

                <div className="mt-2 border-t border-gray-50 pt-1">
                  {r.items?.map((item: any) => (
                    <RxLine key={item.id} item={item} />
                  ))}
                </div>

                {r.status === "REJECTED" && r.rejectReason && (
                  <p className="mt-2 text-xs text-red-600 bg-red-50 border border-red-100 rounded px-2 py-1.5">
                    Rejected: {r.rejectReason}
                  </p>
                )}
              </div>

              <div className="flex flex-col items-end gap-2 shrink-0">
                <StageRail status={r.status} />
                {isOpenable(r) && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      openFulfill(r);
                    }}
                    className="btn-primary text-xs px-3 py-1.5"
                  >
                    Open &amp; Dispense
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
        {requests?.length === 0 && (
          <div className="card p-10 text-center">
            <ClipboardList size={28} className="mx-auto text-gray-300 mb-2" />
            <p className="text-sm text-gray-500 font-medium">
              No prescriptions at this stage
            </p>
            <p className="text-xs text-gray-400 mt-1">
              Prescriptions appear here the moment a nurse issues them from the
              clinic.
            </p>
          </div>
        )}
      </div>

      {/* ── Dispense modal ── */}
      {selected && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-lg space-y-4 max-h-[90vh] overflow-y-auto">
            <div>
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-bold text-gray-900">
                  Dispense — {selected.patientName}
                </h3>
                <StageRail status={selected.status} />
              </div>
              {selected.diagnosis && (
                <p className="text-sm text-gray-600 mt-1">
                  <span className="text-gray-400">Dx:</span> {selected.diagnosis}
                </p>
              )}
              {selected.referralId ? (
                <p className="text-xs text-teal-700 mt-1">
                  Linked referral
                  {selected.referral?.reason
                    ? ` · ${selected.referral.reason}`
                    : ""}
                  {" — "}
                  confirming dispense marks the referral <b>TREATED</b>.
                </p>
              ) : (
                <p className="text-xs text-gray-400 mt-1">
                  Walk-in encounter — quantities below are prefilled from the
                  prescription.
                </p>
              )}
            </div>

            <div className="space-y-3">
              {selected.items.map((item: any) => {
                const chosen = stockMatch(substitute[item.id] || item.drugName);
                const info = availableStock[chosen];
                const directions = [item.dosage, item.frequency, item.duration]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <div
                    key={item.id}
                    className="border border-gray-100 rounded-lg p-3 space-y-2"
                  >
                    {directions && (
                      <p className="text-xs text-teal-700 font-medium">
                        {directions}
                      </p>
                    )}
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <DropSelect
                          className="input text-sm w-full"
                          value={chosen}
                          onChange={(e) =>
                            setSubstitute((p) => ({
                              ...p,
                              [item.id]: e.target.value,
                            }))
                          }
                        >
                          {![chosen].some((n) =>
                            Object.keys(availableStock).includes(n),
                          ) && (
                            <option value={item.drugName}>
                              {item.drugName}
                            </option>
                          )}
                          {Object.entries(availableStock).map(([name, s]) => (
                            <option key={name} value={name}>
                              {name} — {s.total} {s.unit} in stock
                            </option>
                          ))}
                        </DropSelect>
                        <p className="text-xs text-gray-500 mt-1">
                          Requested: {item.quantityRequested}
                          {(item.quantityFulfilled || 0) > 0 &&
                            ` · already given: ${item.quantityFulfilled} · remaining: ${
                              item.quantityRequested - item.quantityFulfilled
                            }`}
                          {info ? (
                            <span className="text-teal-700">
                              {" "}
                              · FEFO: earliest expiry{" "}
                              {info.earliest
                                ? new Date(info.earliest).toLocaleDateString(
                                    "en-GB",
                                  )
                                : "—"}
                            </span>
                          ) : (
                            <span className="text-red-600">
                              {" "}
                              · no in-date stock
                            </span>
                          )}
                        </p>
                      </div>
                      <input
                        type="number"
                        className="input w-24 text-center"
                        value={fulfillData[item.id] || ""}
                        onChange={(e) =>
                          setFulfillData((p) => ({
                            ...p,
                            [item.id]: e.target.value,
                          }))
                        }
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="bg-teal-50 border border-teal-100 rounded-lg px-3 py-2 text-xs text-teal-800">
              {selected.referralId ? (
                <>
                  One action completes the loop: stock is drawn FEFO, the linked
                  referral is marked <b>TREATED</b>, and the CHW sees it on next
                  sync.
                </>
              ) : (
                <>
                  Dispensing draws stock FEFO and updates inventory balances
                  immediately.
                </>
              )}
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => {
                  setSelected(null);
                  setSubstitute({});
                }}
                className="flex-1 border border-gray-200 text-gray-600 py-2 rounded-lg text-sm"
              >
                Cancel
              </button>
              {canReject && selected.status !== "FULFILLED" && (
                <button
                  onClick={handleReject}
                  disabled={rejectMutation.isPending}
                  className="flex-1 border border-red-200 text-red-600 py-2 rounded-lg text-sm font-medium hover:bg-red-50"
                >
                  {rejectMutation.isPending ? "Rejecting…" : "Reject"}
                </button>
              )}
              <button
                onClick={handleFulfill}
                disabled={fulfillMutation.isPending}
                className="flex-1 bg-teal-700 text-white py-2 rounded-lg text-sm"
              >
                {fulfillMutation.isPending
                  ? "Processing..."
                  : selected.referralId
                    ? "Confirm Dispense & Close Referral"
                    : "Confirm Dispense"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
