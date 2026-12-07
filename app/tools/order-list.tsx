import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { ChevronDown, ChevronUp, GripVertical, X } from "lucide-react";
import { cx } from "../ui";

type OrderEntry = { id: number; name: string; detail?: string; options?: ReactNode };

const iconButton = "grid size-11 shrink-0 place-items-center rounded-lg text-muted hover:enabled:bg-surface-2 hover:enabled:text-ink disabled:opacity-40 aria-disabled:opacity-40 aria-disabled:cursor-default";

/** A reorderable list. Drag works with a mouse; buttons and Alt+Arrow keys give the same control without dragging. */
export function OrderList({ entries, selected, disabled, label, onSelect, onMove, onRemove }: {
  entries: OrderEntry[];
  selected?: number;
  disabled: boolean;
  label: string;
  onSelect?: (id: number) => void;
  onMove: (from: number, to: number) => void;
  onRemove?: (index: number) => void;
}) {
  const dragging = useRef<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const move = (from: number, to: number) => {
    if (!disabled && from !== to && from >= 0 && to >= 0 && to < entries.length) onMove(from, to);
  };
  const clearDrag = () => { dragging.current = null; setDragOver(null); };
  return <div className="grid gap-2">
    {entries.length > 1 && <p className="text-[0.82rem] text-muted">Drag to reorder, or use the arrow buttons.</p>}
    <ol aria-label={label} className="grid max-h-[min(55svh,28rem)] gap-1.5 overflow-y-auto p-0.5">
      {entries.map((item, index) => <li key={item.id}
        className={cx("min-w-0 rounded-xl border bg-surface p-1", dragOver === item.id ? "border-brand ring-2 ring-brand/30" : selected === item.id ? "border-line-strong bg-surface-2" : "border-line")}
        onDragOver={(event) => {
          if (dragging.current === null || disabled) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          setDragOver(item.id);
        }}
        onDrop={(event) => {
          if (dragging.current === null) return;
          event.preventDefault();
          move(entries.findIndex(({ id }) => id === dragging.current), index);
          clearDrag();
        }}>
        <div className="flex items-center gap-0.5" onKeyDown={(event) => {
          if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
          event.preventDefault();
          move(index, index + (event.key === "ArrowUp" ? -1 : 1));
        }}>
          <span aria-hidden="true" draggable={!disabled && entries.length > 1} className={cx("grid h-11 w-6 place-items-center text-muted", entries.length > 1 && "cursor-grab")}
            onDragStart={(event) => {
              dragging.current = item.id;
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", "");
            }} onDragEnd={clearDrag}><GripVertical className="size-4" /></span>
          <span aria-hidden="true" className="w-6 shrink-0 text-center text-xs font-semibold text-muted tabular-nums">{index + 1}</span>
          {onSelect ? <button type="button" aria-pressed={selected === item.id} disabled={disabled} aria-label={"Preview " + item.name} title={item.name}
            className="grid min-h-11 min-w-0 flex-1 content-center gap-0.5 rounded-lg px-2 text-left hover:enabled:bg-surface-2" onClick={() => onSelect(item.id)}>
            <strong className="truncate text-[0.93rem]">{item.name}</strong>{item.detail && <span className="text-xs text-muted">{item.detail}</span>}
          </button> : <span title={item.name} className="grid min-h-11 min-w-0 flex-1 content-center gap-0.5 px-2">
            <strong className="truncate text-[0.93rem]">{item.name}</strong>{item.detail && <span className="truncate text-xs text-muted">{item.detail}</span>}
          </span>}
          <button type="button" className={iconButton} disabled={disabled} aria-disabled={index === 0} aria-label={"Move " + item.name + " up"} onClick={() => move(index, index - 1)}><ChevronUp className="size-4.5" /></button>
          <button type="button" className={iconButton} disabled={disabled} aria-disabled={index === entries.length - 1} aria-label={"Move " + item.name + " down"} onClick={() => move(index, index + 1)}><ChevronDown className="size-4.5" /></button>
          {onRemove && <button type="button" className={cx(iconButton, "hover:enabled:text-danger")} disabled={disabled} aria-label={"Remove " + item.name} onClick={() => onRemove(index)}><X className="size-4.5" /></button>}
        </div>
        {item.options}
      </li>)}
    </ol>
  </div>;
}
