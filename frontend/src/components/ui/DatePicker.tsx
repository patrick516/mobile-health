import { useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { DayPicker } from "react-day-picker";
import { format, parseISO } from "date-fns";
import { CalendarDays } from "lucide-react";
import Select from "../shadcn/select";

interface DatePickerProps {
  value: string; // "YYYY-MM-DD"
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  className?: string;
}

export default function DatePicker({ value, onChange, min, max, className = "" }: DatePickerProps) {
  const selected = value ? parseISO(value) : undefined;
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(new Date());
  const now = new Date().getFullYear();
  const first = min ? parseISO(min).getFullYear() : now - 100;
  const last = max ? parseISO(max).getFullYear() : now + 15;
  const months = Array.from({ length: 12 }, (_, i) => ({ value: String(i), label: format(new Date(2000, i, 1), "MMMM") }));
  const years = Array.from({ length: Math.max(last - first + 1, 1) }, (_, i) => String(last - i)).map((y) => ({ value: y, label: y }));

  return (
    <div className={className}>
      <Popover.Root open={open} onOpenChange={(o) => { setOpen(o); if (o) setMonth(selected ?? new Date()); }}>
        <Popover.Trigger type="button" className="flex w-full items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-left text-sm focus:outline-none focus:ring-2 focus:ring-teal-500">
          <CalendarDays size={14} className="text-gray-400" />
          {selected ? format(selected, "dd MMM yyyy") : <span className="text-gray-400">Select date...</span>}
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content align="start" sideOffset={4} className="z-[100] w-72 rounded-xl border border-gray-200 bg-white p-3 shadow-lg">
            <div className="mb-2 grid grid-cols-2 gap-2">
              <Select value={String(month.getMonth())} options={months} onChange={(m) => setMonth(new Date(month.getFullYear(), Number(m), 1))} />
              <Select value={String(month.getFullYear())} options={years} onChange={(y) => setMonth(new Date(Number(y), month.getMonth(), 1))} />
            </div>
            <DayPicker
              mode="single" month={month} onMonthChange={setMonth} selected={selected} hideNavigation
              disabled={[...(min ? [{ before: parseISO(min) }] : []), ...(max ? [{ after: parseISO(max) }] : [])]}
              onSelect={(d) => { if (d) { onChange(format(d, "yyyy-MM-dd")); setOpen(false); } }}
              classNames={{
                month_caption: "hidden", month_grid: "w-full", weekday: "text-xs font-medium text-gray-400",
                day: "text-center text-sm", day_button: "h-9 w-9 rounded-md hover:bg-teal-50",
                today: "font-bold text-teal-700", selected: "[&>button]:bg-teal-700 [&>button]:text-white",
                disabled: "opacity-30",
              }}
            />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}
