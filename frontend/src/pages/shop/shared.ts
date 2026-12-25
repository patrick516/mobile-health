import api from "../../services/api";
export const get = (url: string) => () => api.get(url).then((r) => r.data.data);
export const mwk = (n: number) => `MWK ${Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
export const err = (e: any) => e?.response?.data?.message || "Something went wrong.";
export const card = "rounded-xl border border-gray-200 bg-white p-4";
export const input = "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm";
export const btn = "rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
