"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CameraOff, Download, FileArchive, FlipHorizontal2, Trash2 } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { Alert, button, cx, Field, Panel, PanelHeader, Segmented, subtle, ToolIcon } from "../ui";
import { downloadBlob, downloadZip } from "./workspace-panels";

type Shot = { id: number; blob: Blob; url: string; width: number; height: number };
type Format = "image/jpeg" | "image/png" | "image/webp";
let nextId = 1;

export function WebcamTool({ tool }: { tool: Tool }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [state, setState] = useState<"idle" | "starting" | "live" | "error">("idle");
  const [error, setError] = useState("");
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [camera, setCamera] = useState("");
  const [mirror, setMirror] = useState(true);
  const [timer, setTimer] = useState(0);
  const [countdown, setCountdown] = useState(0);
  // Each photo remounts the flash, which replays its fade (no timer to switch it off).
  const [flashes, setFlashes] = useState(0);
  const [format, setFormat] = useState<Format>("image/jpeg");
  const [shots, setShots] = useState<Shot[]>([]);
  const urls = useRef(new Set<string>());

  const stop = useCallback(() => { stream.current?.getTracks().forEach((track) => track.stop()); stream.current = null; }, []);
  useEffect(() => { const owned = urls.current; return () => { stop(); for (const url of owned) URL.revokeObjectURL(url); }; }, [stop]);

  const start = async (deviceId?: string) => {
    setError(""); setState("starting");
    stop();
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("unsupported");
      // Ask for the largest picture the camera offers; the browser picks the closest it supports.
      const media = await navigator.mediaDevices.getUserMedia({ video: { ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: "user" }), width: { ideal: 3840 }, height: { ideal: 2160 } }, audio: false });
      stream.current = media;
      if (video.current) { video.current.srcObject = media; await video.current.play(); }
      const devices = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === "videoinput");
      setCameras(devices);
      setCamera(media.getVideoTracks()[0]?.getSettings().deviceId ?? deviceId ?? "");
      setState("live");
    } catch (cause) {
      const name = cause instanceof DOMException ? cause.name : cause instanceof Error ? cause.message : "";
      setError(name === "NotAllowedError" ? "Camera access was blocked. Allow the camera in your browser’s site settings, then try again."
        : name === "NotFoundError" || name === "OverconstrainedError" ? "No camera was found. Connect a camera and try again."
        : name === "NotReadableError" ? "The camera is in use by another app. Close it and try again."
        : name === "unsupported" ? "This browser can’t use a camera here. Camera access needs a secure (https) page." : "The camera could not be started.");
      setState("error");
    }
  };

  const capture = async () => {
    const element = video.current;
    if (!element || !element.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = element.videoWidth; canvas.height = element.videoHeight;
    const c = canvas.getContext("2d")!;
    if (mirror) { c.translate(canvas.width, 0); c.scale(-1, 1); }
    c.drawImage(element, 0, 0);
    setFlashes((count) => count + 1);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, format, 0.92));
    if (!blob) return;
    const url = URL.createObjectURL(blob); urls.current.add(url);
    setShots((list) => [{ id: nextId++, blob, url, width: canvas.width, height: canvas.height }, ...list]);
  };
  const ticker = useRef(0);
  useEffect(() => () => clearInterval(ticker.current), []);
  const shoot = () => {
    if (!timer) { void capture(); return; }
    setCountdown(timer);
    let left = timer;
    ticker.current = window.setInterval(() => {
      left--;
      setCountdown(left);
      if (left <= 0) { clearInterval(ticker.current); void capture(); }
    }, 1000);
  };
  const ext = (blob: Blob) => blob.type === "image/jpeg" ? "jpg" : blob.type.split("/")[1];
  const name = (shot: Shot, index: number) => `webcam-${String(shots.length - index).padStart(2, "0")}.${ext(shot.blob)}`;
  const live = state === "live";

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
    <Panel>
      <PanelHeader title="Camera">
        {live && <button type="button" className={button("ghost")} onClick={() => { stop(); setState("idle"); }}><CameraOff aria-hidden="true" />Turn off</button>}
      </PanelHeader>
      <div className="relative grid aspect-video place-items-center overflow-hidden bg-zinc-950">
        <video ref={video} playsInline muted aria-label="Camera preview" className={cx("size-full object-contain", mirror && "-scale-x-100", !live && "hidden")} />
        {!live && <div className="grid max-w-sm justify-items-center gap-3 p-6 text-center text-zinc-200">
          <ToolIcon tool={tool} size="lg" />
          <p className="text-[0.95rem]">Take photos with your webcam. Pictures stay in this browser until you download them.</p>
          <button type="button" className={button("primary")} disabled={state === "starting"} onClick={() => { void start(); }}><Camera aria-hidden="true" />{state === "starting" ? "Starting…" : "Turn on camera"}</button>
          {error && <Alert>{error}</Alert>}
        </div>}
        {countdown > 0 && <span aria-live="assertive" className="absolute inset-0 grid place-items-center text-8xl font-black text-white drop-shadow-lg">{countdown}</span>}
        {flashes > 0 && <span key={flashes} aria-hidden="true" className="pointer-events-none absolute inset-0 bg-white opacity-0 animate-[shutter_180ms_ease-out]" />}
      </div>
      {live && <div className="flex flex-wrap items-center justify-center gap-3 border-t border-line p-3">
        <button type="button" aria-label={"Take photo" + (timer ? ` in ${timer} seconds` : "")} disabled={countdown > 0} onClick={shoot}
          className="grid size-16 place-items-center rounded-full border-4 border-brand bg-surface shadow-md hover:enabled:scale-105 disabled:opacity-50"><span className="size-11 rounded-full bg-brand" /></button>
      </div>}
    </Panel>
    <div className="grid min-w-0 gap-3 lg:sticky lg:top-4">
      <Panel>
        <PanelHeader title="Settings" />
        <div className="grid gap-4 p-4">
          {cameras.length > 1 && <Field label="Camera"><select value={camera} onChange={(event) => { setCamera(event.target.value); void start(event.target.value); }}>
            {cameras.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || "Camera " + (index + 1)}</option>)}
          </select></Field>}
          <label className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={mirror} onChange={(event) => setMirror(event.target.checked)} /><FlipHorizontal2 className="size-4" aria-hidden="true" />Mirror the picture, like a selfie camera</label>
          <Segmented label={"Timer"} value={String(timer)} options={[["0", "Off"], ["3", "3 s"], ["10", "10 s"]]} onChange={(value) => setTimer(Number(value))} />
          <Segmented label="Save as" value={format} options={[["image/jpeg", "JPEG"], ["image/png", "PNG"], ["image/webp", "WebP"]]} onChange={setFormat} />
          {!live && state !== "error" && <p className={subtle}>Your browser will ask for permission to use the camera.</p>}
        </div>
      </Panel>
      {shots.length > 0 && <Panel>
        <PanelHeader title={shots.length + (shots.length === 1 ? " photo" : " photos")}>
          {shots.length > 1 && <button type="button" className={button("secondary")} onClick={() => { void downloadZip(shots.map((shot, index) => ({ name: name(shot, index), data: shot.blob })), "webcam-photos.zip"); }}><FileArchive aria-hidden="true" />ZIP</button>}
        </PanelHeader>
        <ul className="grid grid-cols-2 gap-2 p-3">
          {shots.map((shot, index) => <li key={shot.id} className="grid gap-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={shot.url} alt={"Photo " + (shots.length - index)} className="aspect-video w-full rounded-lg bg-zinc-900 object-cover" />
            <div className="flex items-center justify-between text-xs text-muted"><span className="tabular-nums">{shot.width} × {shot.height}</span>
              <span className="flex">
                <button type="button" aria-label={"Download photo " + (shots.length - index)} className="grid size-9 place-items-center rounded-md hover:bg-surface-2 hover:text-ink" onClick={() => downloadBlob(shot.blob, name(shot, index))}><Download className="size-4" /></button>
                <button type="button" aria-label={"Delete photo " + (shots.length - index)} className="grid size-9 place-items-center rounded-md hover:bg-surface-2 hover:text-danger" onClick={() => setShots((list) => list.filter((item) => item.id !== shot.id))}><Trash2 className="size-4" /></button>
              </span></div>
          </li>)}
        </ul>
      </Panel>}
    </div>
  </div>;
}
