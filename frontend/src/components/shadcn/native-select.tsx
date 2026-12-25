import { Children, Fragment, isValidElement, useState, type ReactNode } from "react";
import * as S from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";

type Props = {
  value?: string | number; defaultValue?: string | number; name?: string; id?: string;
  disabled?: boolean; required?: boolean; className?: string; children?: ReactNode;
  onChange?: (e: { target: { value: string; name: string } }) => void;
};
type Option = { value: string; label: ReactNode; disabled?: boolean };
const EMPTY = "__empty";

const read = (nodes: ReactNode): Option[] =>
  (Children.toArray(nodes) as any[]).flatMap((n) => {
    if (!isValidElement<any>(n)) return [];
    if (n.type === Fragment || n.type === "optgroup") return read(n.props.children);
    const label = n.props.children;
    const value = String(n.props.value ?? [label].flat().join(""));
    return [{ value, label, disabled: n.props.disabled }];
  });

export default function NativeSelect({ value, defaultValue, name = "", id, disabled, required, className, children, onChange }: Props) {
  const options = read(children);
  const [own, setOwn] = useState(String(defaultValue ?? options[0]?.value ?? ""));
  const current = value !== undefined ? String(value) : own;
  const known = options.some((o) => o.value === current);
  return (
    <S.Root disabled={disabled} required={required} value={known ? current || EMPTY : ""}
      onValueChange={(v) => { const next = v === EMPTY ? "" : v; setOwn(next); onChange?.({ target: { value: next, name } }); }}>
      {name && <input type="hidden" name={name} value={current} />}
      <S.Trigger id={id} className={`inline-flex items-center justify-between gap-2 text-left disabled:opacity-50 ${className || "rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"}`}>
        <S.Value placeholder="Select..." />
        <S.Icon><ChevronDown size={16} className="text-gray-400" /></S.Icon>
      </S.Trigger>
      <S.Portal>
        <S.Content position="popper" sideOffset={4} className="z-[100] max-h-64 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-lg border border-gray-200 bg-white text-gray-800 shadow-lg">
          <S.Viewport className="p-1">
            {options.map((o) => (
              <S.Item key={o.value || EMPTY} value={o.value || EMPTY} disabled={o.disabled} className="flex cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2 text-sm outline-none data-[disabled]:opacity-40 data-[highlighted]:bg-teal-50">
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
