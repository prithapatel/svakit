import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { isImageFile, openBitmap } from "@/lib/image-edits";
import { createImagesPdf, imagePageLayout, paperSizes } from "@/lib/pdf-images";
import type { ImagePageSettings } from "@/lib/pdf-images";
import { moveItem } from "@/lib/pdf-pages";
import { Download, ImagePlus, LoaderCircle } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { Alert, button, Field, linkButton, Panel, PanelHeader, RangeField, Stage } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { OrderList } from "./order-list";
import { PdfPager } from "./pdf-preview";
import { downloadBlob, WorkspacePanels } from "./workspace-panels";

type Source = { id: number; file: File; url: string; width: number; height: number };
const initialSettings: ImagePageSettings = { size: "A4", orientation: "auto", placement: "fit", margin: 24, quality: 85 };

export function ImagesToPdf({ tool }: { tool: Tool }) {
  const urls = useRef(new Set<string>());
  const job = useRef(0);
  const nextId = useRef(1);
  const active = useRef(false);
  const [images, setImages] = useState<Source[]>([]);
  const [selected, setSelected] = useState<number>();
  const [settings, setSettings] = useState(initialSettings);
  const [busy, setBusy] = useState<"opening" | "exporting" | null>(null);
  const [status, setStatus] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const image = images.find(({ id }) => id === selected) ?? images[0];
  const index = image ? images.indexOf(image) : 0;
  const layout = image ? imagePageLayout(image, settings) : null;
  const isFitImage = settings.size === "image";

  useEffect(() => () => { job.current++; active.current = false; }, []);
  useEffect(() => {
    const owned = urls.current;
    return () => {
      for (const url of owned) URL.revokeObjectURL(url);
      owned.clear();
    };
  }, []);

  const choose = useCallback(async (files: File[]) => {
    if (!files.length || active.current) return;
    active.current = true;
    const ticket = ++job.current;
    setBusy("opening");
    setStatus("Opening images…");
    setErrors([]);
    const opened: Source[] = [];
    const failed: string[] = [];
    try {
      for (const file of files) {
        if (job.current !== ticket) return;
        try {
          if (!isImageFile(file)) throw new Error("Choose an image file.");
          const bitmap = await openBitmap(file);
          try {
            if (job.current !== ticket) return;
            const url = URL.createObjectURL(file);
            urls.current.add(url);
            opened.push({ id: nextId.current++, file, url, width: bitmap.width, height: bitmap.height });
          } finally { bitmap.close(); }
        } catch {
          failed.push(file.name + " could not be opened. Try a PNG, JPEG, or WebP copy.");
        }
      }
      if (job.current !== ticket) return;
      if (opened.length) {
        setImages((current) => [...current, ...opened]);
        setSelected((current) => current ?? opened[0].id);
      }
      setErrors(failed);
      setStatus(opened.length ? opened.length + (opened.length === 1 ? " image added." : " images added.") : "");
    } finally {
      if (job.current === ticket) { active.current = false; setBusy(null); }
    }
  }, []);

  const intake = useFileIntake({ slug: "images-to-pdf", accept: "image/*,.heic,.heif", allows: isImageFile, multiple: true, disabled: Boolean(busy), onFiles: (files) => { void choose(files); } });

  const update = (values: Partial<ImagePageSettings>) => setSettings((current) => ({ ...current, ...values }));
  const move = (from: number, to: number) => {
    setImages(moveItem(images, from, to));
    setStatus(images[from].file.name + " moved to page " + (to + 1) + ".");
  };
  const remove = (position: number) => {
    const removed = images[position];
    URL.revokeObjectURL(removed.url);
    urls.current.delete(removed.url);
    setImages(images.filter((_, index) => index !== position));
    if (removed.id === selected) setSelected(undefined);
    setStatus(removed.file.name + " removed.");
  };

  const save = async () => {
    if (!images.length || active.current) return;
    const ticket = ++job.current;
    active.current = true;
    setBusy("exporting");
    setErrors([]);
    setStatus("Preparing PDF…");
    try {
      const result = await createImagesPdf(images.map(({ file }) => file), settings,
        (page) => setStatus("Preparing page " + (page + 1) + " of " + images.length + "…"),
        () => job.current !== ticket);
      if (!result || job.current !== ticket) return;
      downloadBlob(new Blob([new Uint8Array(result)], { type: "application/pdf" }), "images.pdf");
      setStatus("Download started.");
    } catch {
      if (job.current === ticket) {
        setErrors(["The PDF could not be saved. Try fewer images or replace any image that does not open."]);
        setStatus("");
      }
    } finally {
      if (job.current === ticket) { active.current = false; setBusy(null); }
    }
  };

  if (!image) return <>
    <FileDrop tool={tool} intake={intake} action="Choose images" title="Drop images to make a PDF"
      formats="Each image becomes one page. Arrange them, pick a page size, and preview before saving.">
      {busy && <p role="status" className="inline-flex items-center gap-2 text-sm text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />{status}</p>}
    </FileDrop>
    {errors.length > 0 && <Alert className="mt-3"><ul className="grid gap-1">{errors.map((error, index) => <li key={index}>{error}</li>)}</ul></Alert>}
  </>;

  return <div {...intake.dropTarget}>
    {intake.input}
    <p role="status" className={busy ? "mb-3 rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-sm" : "sr-only"}>{status}</p>
    {errors.length > 0 && <Alert className="mb-3"><ul className="grid gap-1">{errors.map((error, index) => <li key={index}>{error}</li>)}</ul></Alert>}
    <WorkspacePanels phone="stack" inputLabel="Settings" resultLabel="Preview" ready busy={Boolean(busy)}>
      <Panel>
        <PanelHeader title="Images in page order">
          <button type="button" className={linkButton} disabled={Boolean(busy)} onClick={intake.pick}><ImagePlus aria-hidden="true" />Add images</button>
        </PanelHeader>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-4">
          <OrderList entries={images.map((item) => ({ id: item.id, name: item.file.name, detail: item.width + " × " + item.height + " px" }))}
            selected={image.id} disabled={Boolean(busy)} label="Image page order" onSelect={setSelected} onMove={move} onRemove={remove} />
          <fieldset className="grid min-w-0 gap-3 rounded-xl border border-line p-3" disabled={Boolean(busy)}>
            <legend className="px-1 text-sm font-semibold">Page setup</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Page size"><select value={settings.size} onChange={(event) => update({ size: event.target.value as ImagePageSettings["size"] })}>
                {Object.keys(paperSizes).map((size) => <option key={size}>{size}</option>)}<option value="image">Fit image</option>
              </select></Field>
              {!isFitImage && <Field label="Orientation"><select value={settings.orientation} onChange={(event) => update({ orientation: event.target.value as ImagePageSettings["orientation"] })}>
                <option value="auto">Auto</option><option value="portrait">Portrait</option><option value="landscape">Landscape</option>
              </select></Field>}
              {!isFitImage && <Field label="Placement"><select value={settings.placement} onChange={(event) => update({ placement: event.target.value as ImagePageSettings["placement"] })}>
                <option value="fit">Fit inside</option><option value="fill">Fill page</option>
              </select></Field>}
            </div>
            <RangeField label="Margin" value={settings.margin} min={0} max={72} unit=" pt" disabled={Boolean(busy)} onChange={(margin) => update({ margin })} />
            <RangeField label="Image quality" value={settings.quality} min={40} max={100} unit="%" disabled={Boolean(busy)} onChange={(quality) => update({ quality })} />
          </fieldset>
        </div>
      </Panel>
      <Panel>
        <PanelHeader title="Preview">
          <button type="button" className={button("primary")} disabled={Boolean(busy)} onClick={save}>
            {busy === "exporting" ? <><LoaderCircle className="animate-spin" aria-hidden="true" />Preparing…</> : <><Download aria-hidden="true" />Download PDF</>}
          </button>
        </PanelHeader>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 p-4">
          <p className="text-sm font-semibold">Output: {images.length} {images.length === 1 ? "page" : "pages"}</p>
          <PdfPager index={index} count={images.length} onChange={(position) => setSelected(images[position].id)} />
          {layout && <>
            <p className="pdf-caption text-center text-[0.82rem] text-muted [overflow-wrap:anywhere]">{image.file.name} · {Math.round(layout.pageWidth)} × {Math.round(layout.pageHeight)} pt</p>
            <ImagePagePreview source={image} layout={layout} />
          </>}
        </div>
      </Panel>
    </WorkspacePanels>
  </div>;
}

function ImagePagePreview({ source, layout }: { source: Source; layout: ReturnType<typeof imagePageLayout> }) {
  const { pageWidth, pageHeight, clip, image } = layout;
  const percent = (value: number, total: number) => value / total * 100 + "%";
  return <Stage minHeight="min-h-72">
    <div className="pdf-image-paper relative max-w-full overflow-hidden bg-white shadow-md" style={{ aspectRatio: pageWidth + " / " + pageHeight, width: "calc(min(31rem, 60svh) * " + (pageWidth / pageHeight) + ")" }}>
      <div className="absolute overflow-hidden" style={{ left: percent(clip.x, pageWidth), top: percent(clip.y, pageHeight), width: percent(clip.width, pageWidth), height: percent(clip.height, pageHeight) }}>
        <Image unoptimized src={source.url} alt={"Page preview of " + source.file.name} width={source.width} height={source.height}
          className="absolute" style={{ left: percent(image.x - clip.x, clip.width), top: percent(clip.height + clip.y - image.y - image.height, clip.height),
            width: percent(image.width, clip.width), height: percent(image.height, clip.height), maxWidth: "none" }} />
      </div>
    </div>
  </Stage>;
}
