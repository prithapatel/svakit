"use client";

import { useState } from "react";
import { Eye, EyeOff, FileUp, Lock, LockOpen, X } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { CryptError, decryptFile, encryptFile, isEncrypted, passwordStrength } from "@/lib/files/crypt";
import { formatBytes } from "@/lib/files/detect";
import { Alert, button, cx, Field, Panel, PanelHeader, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadBlob } from "./workspace-panels";

function PasswordInput({ label, value, onChange, autoComplete }: { label: string; value: string; onChange: (v: string) => void; autoComplete: string }) {
  const [shown, setShown] = useState(false);
  return <Field label={label}>
    <span className="relative flex">
      <input type={shown ? "text" : "password"} value={value} autoComplete={autoComplete} spellCheck={false} className="pr-12" onChange={(event) => onChange(event.target.value)} />
      <button type="button" aria-label={shown ? "Hide password" : "Show password"} aria-pressed={shown} onClick={() => setShown(!shown)} className="absolute inset-y-0 right-0 grid w-11 place-items-center text-muted hover:text-ink">{shown ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>
    </span>
  </Field>;
}

export function FileCryptTool({ tool }: { tool: Tool }) {
  const [mode, setMode] = useState<"encrypt" | "decrypt">(tool.slug === "decrypt-file" ? "decrypt" : "encrypt");
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState<{ tone: "danger" | "success"; text: string } | null>(null);
  const intake = useFileIntake({ slug: tool.slug, accept: "*/*", allows: () => true, onFiles: ([f]) => {
    setFile(f); setMessage(null);
    // Opening an encrypted file switches to decrypting, whatever page you're on.
    void isEncrypted(f).then((enc) => setMode(enc ? "decrypt" : "encrypt"));
  } });
  const strength = passwordStrength(password);
  const mismatch = mode === "encrypt" && confirm.length > 0 && confirm !== password;
  const ready = !!file && !!password && (mode === "decrypt" || (confirm === password));
  const run = async () => {
    if (!file) return;
    setMessage(null); setProgress(0);
    try {
      if (mode === "encrypt") {
        const blob = await encryptFile(file, { name: file.name, type: file.type, size: file.size, modified: file.lastModified }, password, setProgress);
        downloadBlob(blob, file.name + ".svakit");
        setMessage({ tone: "success", text: `Encrypted ${file.name} (${formatBytes(file.size)}). Keep the password safe: without it, the file can’t be recovered.` });
      } else {
        const { meta, blob } = await decryptFile(file, password, setProgress);
        downloadBlob(blob, meta.name || file.name.replace(/\.svakit$/i, ""));
        setMessage({ tone: "success", text: `Decrypted ${meta.name} (${formatBytes(meta.size)}). The file was checked and hasn’t been changed.` });
      }
    } catch (cause) { setMessage({ tone: "danger", text: cause instanceof CryptError ? cause.message : "Something went wrong. The file may be too large for this browser’s memory." }); }
    finally { setProgress(null); }
  };
  if (!file) return <FileDrop tool={tool} intake={intake} title={mode === "encrypt" ? "Open a file to encrypt" : "Open an encrypted file"} formats={mode === "encrypt" ? "Any file, any size your device can hold. You get a .svakit file only your password can open." : "A .svakit file made with Encrypt File. You’ll need the password it was encrypted with."} action="Choose file" />;
  const meter = ["bg-danger", "bg-danger", "bg-amber-500", "bg-success", "bg-success"][strength.score];
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start" {...intake.dropTarget}>
    {intake.input}
    <Panel>
      <PanelHeader title={mode === "encrypt" ? "Encrypt" : "Decrypt"}>
        <div role="group" aria-label="Mode" className="flex gap-1 rounded-lg bg-surface-2 p-0.5">
          {(["encrypt", "decrypt"] as const).map((m) => <button key={m} type="button" aria-pressed={mode === m} onClick={() => { setMode(m); setMessage(null); }} className={cx("min-h-9 rounded-md px-3 text-sm font-semibold capitalize", mode === m ? "bg-surface text-ink shadow-sm" : "text-muted")}>{m}</button>)}
        </div>
      </PanelHeader>
      <form className="grid gap-4 p-4" onSubmit={(event) => { event.preventDefault(); if (ready) void run(); }}>
        <div className="flex items-center gap-3 rounded-xl border border-line p-3">
          {mode === "encrypt" ? <LockOpen className="size-5 shrink-0 text-muted" aria-hidden="true" /> : <Lock className="size-5 shrink-0 text-brand dark:text-accent" aria-hidden="true" />}
          <div className="min-w-0 flex-1"><p className="truncate font-semibold">{file.name}</p><p className="text-sm text-muted">{formatBytes(file.size)}</p></div>
          <button type="button" className={button("ghost")} onClick={intake.pick}><FileUp aria-hidden="true" />Change</button>
          <button type="button" aria-label="Remove file" className={button("ghost")} onClick={() => setFile(null)}><X aria-hidden="true" /></button>
        </div>
        <PasswordInput label="Password" value={password} onChange={setPassword} autoComplete={mode === "encrypt" ? "new-password" : "current-password"} />
        {mode === "encrypt" && <>
          {password && <div className="grid gap-1"><div className="h-1.5 overflow-hidden rounded-full bg-surface-2"><div className={cx("h-full rounded-full", meter)} style={{ width: `${(strength.score + 1) * 20}%` }} /></div><p className="text-sm text-muted"><strong className="text-ink">{strength.label}</strong> · about {strength.bits} bits. Four or more random words make a strong, memorable password.</p></div>}
          <PasswordInput label="Confirm password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
          {mismatch && <p className="text-sm text-danger">The passwords don’t match.</p>}
        </>}
        <button type="submit" className={button("primary")} disabled={!ready || progress !== null}>{mode === "encrypt" ? <Lock aria-hidden="true" /> : <LockOpen aria-hidden="true" />}{progress !== null ? `${mode === "encrypt" ? "Encrypting" : "Decrypting"}… ${Math.round(progress * 100)}%` : mode === "encrypt" ? "Encrypt and download" : "Decrypt and download"}</button>
        {progress !== null && <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} className="h-1.5 overflow-hidden rounded-full bg-surface-2"><div className="h-full bg-brand transition-[width]" style={{ width: `${progress * 100}%` }} /></div>}
        {message && <Alert tone={message.tone}>{message.text}</Alert>}
      </form>
    </Panel>
    <Panel>
      <PanelHeader title="How it works" />
      <div className="grid gap-2 p-4 text-sm">
        <p>Your password is stretched with PBKDF2-SHA-256 (600,000 rounds, random salt) into an AES-256-GCM key.</p>
        <p>The file is sealed in 1 MB pieces, each checked on decryption, so any change, missing piece, or wrong password is caught instead of producing a broken file.</p>
        <p>The original file name is stored inside the encrypted data.</p>
        <p className={subtle}>There’s no recovery. If you lose the password, the file is gone for good.</p>
      </div>
    </Panel>
  </div>;
}
