"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Moon, Plus, Sun, X } from "lucide-react";
import { allZones, dayShift, formatOffset, hourIn, localZone, popularZones, timeIn, wallToInstant, zoneLabel, zoneOffset, zoneRegion } from "@/lib/utilities/zones";
import { Field, Panel, PanelHeader, button, cx, linkButton, scrollRegion, subtle } from "../ui";
import { CopyButton } from "./common";

function useNow(interval = 1000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), interval); return () => clearInterval(t); }, [interval]);
  return now;
}
function useSavedZones(key: string, fallback: string[]) {
  const [zones, setZones] = useState<string[]>(() => {
    try { const saved = JSON.parse(localStorage.getItem(key) ?? "null"); if (Array.isArray(saved) && saved.every((z) => typeof z === "string")) return saved; } catch { /* default */ }
    return fallback;
  });
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(zones)); } catch { /* ignore */ } }, [key, zones]);
  return [zones, setZones] as const;
}

function ZonePicker({ exclude, onPick }: { exclude: string[]; onPick: (zone: string) => void }) {
  const [query, setQuery] = useState("");
  const options = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/\s+/g, "_");
    const zones = allZones().filter((z) => !exclude.includes(z));
    return (q ? zones.filter((z) => z.toLowerCase().includes(q)) : popularZones.filter((z) => !exclude.includes(z))).slice(0, 8);
  }, [query, exclude]);
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
    <Field label="Add a city or time zone"><input type="search" value={query} placeholder="Tokyo, Berlin, New York…" onChange={(event) => setQuery(event.target.value)} /></Field>
    <ul className="flex flex-wrap gap-1.5">{options.map((zone) => <li key={zone}><button type="button" className={button("secondary", undefined, "sm")} onClick={() => { onPick(zone); setQuery(""); }}><Plus aria-hidden="true" />{zoneLabel(zone)}</button></li>)}</ul>
    {query && !options.length && <p className={subtle}>No time zone matches “{query}”. Try the largest city nearby.</p>}
  </div>;
}

const isNight = (hour: number) => hour < 6 || hour >= 20;

export function WorldClockTool() {
  const now = useNow();
  const here = localZone();
  const [zones, setZones] = useSavedZones("svakit-world-clock", ["America/New_York", "Europe/London", "Asia/Kolkata", "Asia/Tokyo"]);
  const move = (index: number, by: number) => setZones((list) => { const next = [...list]; const [z] = next.splice(index, 1); next.splice(index + by, 0, z); return next; });
  const hereOffset = zoneOffset(here, now);

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <Panel>
        <div className="flex flex-wrap items-end justify-between gap-2 p-5">
          <div><p className="text-sm text-muted">Your time · {zoneLabel(here)} · {formatOffset(hereOffset)}</p><p className="text-[clamp(2.4rem,8vw,4rem)] leading-none font-bold tabular-nums">{timeIn(here, now, { hour: "numeric", minute: "2-digit", second: "2-digit" })}</p></div>
          <p className="text-muted">{timeIn(here, now, { weekday: "long", month: "long", day: "numeric" })}</p>
        </div>
      </Panel>
      <ul className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2">
        {zones.map((zone, index) => {
          const hour = hourIn(zone, now), shift = dayShift(zone, here, now), diff = (zoneOffset(zone, now) - hereOffset) / 60;
          return <li key={zone}><Panel className="h-full">
            <div className="grid grid-cols-[minmax(0,1fr)] gap-1 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0"><p className="truncate font-bold">{zoneLabel(zone)}</p><p className="text-xs text-muted">{zoneRegion(zone)} · {formatOffset(zoneOffset(zone, now))}</p></div>
                <div className="flex shrink-0">
                  <button type="button" className={button("ghost")} aria-label={`Move ${zoneLabel(zone)} up`} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp aria-hidden="true" /></button>
                  <button type="button" className={button("ghost")} aria-label={`Move ${zoneLabel(zone)} down`} disabled={index === zones.length - 1} onClick={() => move(index, 1)}><ArrowDown aria-hidden="true" /></button>
                  <button type="button" className={button("ghost")} aria-label={`Remove ${zoneLabel(zone)}`} onClick={() => setZones(zones.filter((z) => z !== zone))}><X aria-hidden="true" /></button>
                </div>
              </div>
              <p className="flex items-center gap-2 text-3xl font-bold tabular-nums">{isNight(hour) ? <Moon className="size-5 text-muted" aria-label="Night" /> : <Sun className="size-5 text-amber-500" aria-label="Day" />}{timeIn(zone, now)}</p>
              <p className="text-sm text-muted">{shift === 1 ? "Tomorrow" : shift === -1 ? "Yesterday" : "Today"} · {diff === 0 ? "same time as you" : `${Math.abs(diff)} h ${diff > 0 ? "ahead" : "behind"}`}</p>
            </div>
          </Panel></li>;
        })}
      </ul>
    </div>
    <Panel>
      <PanelHeader title="Cities" />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 p-4">
        <ZonePicker exclude={zones} onPick={(zone) => setZones([...zones, zone])} />
        <p className={subtle}>Your list is saved on this device. Daylight saving changes are applied automatically.</p>
      </div>
    </Panel>
  </div>;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function TimezoneConverterTool() {
  const here = localZone();
  const [from, setFrom] = useState(here);
  const [when, setWhen] = useState(() => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`; });
  const [zones, setZones] = useSavedZones("svakit-tz-converter", ["America/New_York", "Europe/London", "Asia/Kolkata", "Asia/Tokyo"]);
  const match = when.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  const instant = match ? wallToInstant(from, +match[1], +match[2], +match[3], +match[4], +match[5]) : null;
  const shown = [from, ...zones.filter((z) => z !== from)];
  const summary = instant ? shown.map((zone) => `${zoneLabel(zone)}: ${timeIn(zone, instant, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`).join("\n") : null;
  // Meeting planner: the next 24 hours from the chosen time, colored by local working hours.
  const hours = instant ? Array.from({ length: 24 }, (_, i) => new Date(instant.getTime() + i * 3600000)) : [];
  const zoneOptions = useMemo(() => allZones(), []);

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start">
      <Panel>
        <PanelHeader title="Convert" />
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4">
          <Field label="Date and time"><input type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} /></Field>
          <Field label="In time zone"><select value={from} onChange={(event) => setFrom(event.target.value)}>{zoneOptions.map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}{z === here ? " (yours)" : ""}</option>)}</select></Field>
          <button type="button" className={linkButton} onClick={() => { const d = new Date(); setFrom(here); setWhen(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`); }}>Use the current time</button>
          <ZonePicker exclude={shown} onPick={(zone) => setZones([...zones, zone])} />
        </div>
      </Panel>
      <Panel>
        <PanelHeader title="Same moment around the world"><CopyButton text={summary} label="Copy all" /></PanelHeader>
        <ul className="divide-y divide-line" aria-live="polite">
          {instant && shown.map((zone) => {
            const shift = dayShift(zone, from, instant);
            return <li key={zone} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1"><p className="font-semibold">{zoneLabel(zone)}{zone === from && <span className="ml-2 text-xs text-muted">source</span>}</p><p className="text-xs text-muted">{zone.replace(/_/g, " ")} · {formatOffset(zoneOffset(zone, instant))}</p></div>
              <div className="text-right"><p className="text-xl font-bold tabular-nums">{timeIn(zone, instant)}</p><p className={cx("text-xs", shift ? "font-semibold text-brand dark:text-accent" : "text-muted")}>{timeIn(zone, instant, { weekday: "short", month: "short", day: "numeric" })}{shift ? (shift > 0 ? " · next day" : " · day before") : ""}</p></div>
              {zone !== from && <button type="button" className={button("ghost")} aria-label={`Remove ${zoneLabel(zone)}`} onClick={() => setZones(zones.filter((z) => z !== zone))}><X aria-hidden="true" /></button>}
            </li>;
          })}
          {!instant && <li className="p-4 text-sm text-muted">Pick a date and time.</li>}
        </ul>
      </Panel>
    </div>
    {instant && <Panel>
      <PanelHeader title="Meeting planner: next 24 hours" />
      <div {...scrollRegion("Time zone table")} className="overflow-x-auto p-4">
        <table className="w-full min-w-[48rem] border-separate border-spacing-0.5 text-center text-xs tabular-nums">
          <tbody>{shown.map((zone) => <tr key={zone}>
            <th scope="row" className="sticky left-0 bg-surface pr-2 text-left font-semibold whitespace-nowrap">{zoneLabel(zone)}</th>
            {hours.map((moment, i) => { const h = hourIn(zone, moment); const work = h >= 9 && h < 17, awake = h >= 7 && h < 22;
              return <td key={i} title={timeIn(zone, moment, { weekday: "short", hour: "numeric" })} className={cx("rounded px-0.5 py-1.5", work ? "bg-brand font-semibold text-brand-ink" : awake ? "bg-surface-2" : "bg-surface-3 text-muted")}>{h}</td>; })}
          </tr>)}</tbody>
        </table>
        <p className={cx(subtle, "mt-2 flex flex-wrap items-center gap-x-4 gap-y-1")}>
          <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded-sm bg-brand" aria-hidden="true" />Working hours (9:00–17:00)</span>
          <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded-sm bg-surface-2 ring-1 ring-line" aria-hidden="true" />Awake (7:00–22:00)</span>
          <span className="inline-flex items-center gap-1.5"><span className="size-3 rounded-sm bg-surface-3 ring-1 ring-line" aria-hidden="true" />Night</span>
        </p>
        <p className={cx(subtle, "mt-1")}>Columns line up the same moment in every city; the first column is the time you picked. Scroll sideways for all 24 hours.</p>
      </div>
    </Panel>}
  </div>;
}
