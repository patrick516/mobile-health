import * as S from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";

type Props = {
  value: string; onChange: (v: string) => void; placeholder?: string;
  options: { value: string; label: string }[];
};
const ALL = "__all"; // Radix does not allow an empty item value

export default function Select({ value, onChange, placeholder, options }: Props) {
  const current = value || (options.some((o) => o.value === "") ? ALL : "");
  return (
    <S.Root value={current} onValueChange={(v) => onChange(v === ALL ? "" : v)}>
      <S.Trigger className="flex w-full items-center justify-between gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600">
        <S.Value placeholder={placeholder} />
        <S.Icon><ChevronDown size={16} className="text-gray-400" /></S.Icon>
      </S.Trigger>
      <S.Portal>
        <S.Content position="popper" sideOffset={4} className="z-[100] max-h-64 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg">
          <S.Viewport className="p-1">
            {options.map((o) => (
              <S.Item key={o.value || ALL} value={o.value || ALL} className="flex cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2 text-sm outline-none data-[highlighted]:bg-teal-50 data-[highlighted]:text-teal-800">
                <S.ItemText>{o.label}</S.ItemText>
                <S.ItemIndicator><Check size={14} /></S.ItemIndicator>
              </S.Item>
            ))}
          </S.Viewport>
        </S.Content>
      </S.Portal>
    </S.Root>
  );
}
