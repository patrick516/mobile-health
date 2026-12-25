import { useEffect, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { DayPicker } from "react-day-picker";
import { format, parseISO } from "date-fns";
import { CalendarDays } from "lucide-react";
import Select from "./select";

const MONTHS = Array.from({ length: 12 }, (_, i) => ({ value: String(i), label: format(new Date(2000, i, 1), "MMMM") }));

type Props = { value?: string; onChange?: (v: string) => void; name?: string; placeholder?: string };

export default function DateField({ value, onChange, name, placeholder = "Pick a date" }: Props) {
  const [own, setOwn] = useState("");
  const current = value ?? own;
  const selected = current ? parseISO(current) : undefined;
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(new Date());
  const ref = useRef<HTMLInputElement>(null);
  const thisYear = new Date().getFullYear();
  const years = Array.from({ length: 21 }, (_, i) => String(thisYear - 10 + i)).map((y) => ({ value: y, label: y }));

  // Clear when the surrounding form is reset
  useEffect(() => {
    const form = ref.current?.form;
    const clear = () => setOwn("");
    form?.addEventListener("reset", clear);
    return () => form?.removeEventListener("reset", clear);
  }, []);

  return (
    <Popover.Root open={open} onOpenChange={(o) => { setOpen(o); if (o) setMonth(selected ?? new Date()); }}>
      <input ref={ref} type="hidden" name={name} value={current} />
      <Popover.Trigger type="button" className="flex w-full items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-left text-sm focus:outline-none focus:ring-2 focus:ring-teal-600">
        <CalendarDays size={16} className="text-gray-400" />
        {selected ? format(selected, "dd MMM yyyy") : <span className="text-gray-400">{placeholder}</span>}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={4} className="z-50 w-72 rounded-xl border border-gray-200 bg-white p-3 shadow-lg">
          <div className="mb-2 grid grid-cols-2 gap-2">
            <Select value={String(month.getMonth())} options={MONTHS} onChange={(m) => setMonth(new Date(month.getFullYear(), Number(m), 1))} />
            <Select value={String(month.getFullYear())} options={years} onChange={(y) => setMonth(new Date(Number(y), month.getMonth(), 1))} />
          </div>
          <DayPicker
            mode="single" month={month} onMonthChange={setMonth} selected={selected} hideNavigation
            onSelect={(d) => { if (!d) return; const v = format(d, "yyyy-MM-dd"); setOwn(v); onChange?.(v); setOpen(false); }}
            classNames={{
              month_caption: "hidden", month_grid: "w-full", weekday: "text-xs font-medium text-gray-400",
              day: "text-center text-sm", day_button: "h-9 w-9 rounded-md hover:bg-teal-50",
              today: "font-bold text-teal-700", selected: "[&>button]:bg-teal-700 [&>button]:text-white",
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
