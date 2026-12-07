"use client";

import { useState } from "react";
import { ArrowDownUp, Eye, EyeOff, LoaderCircle, Lock, LockOpen, ShieldCheck } from "lucide-react";
import type { Tool } from "@/lib/tools";
import { decryptText, encryptText } from "@/lib/text/cipher";
import { Alert, button, cx, Field, linkButton, Panel, PanelHeader, Segmented, subtle } from "../ui";
import { CopyButton, editorClasses, editorClass } from "./common";
import { downloadText } from "./workspace-panels";

type Mode = "encrypt" | "decrypt";

export function CipherTool({ tool }: { tool: Tool }) {
  const [mode, setMode] = useState<Mode>(tool.slug === "decrypt-text" ? "decrypt" : "encrypt");
  const [input, setInput] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [output, setOutput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const encrypt = mode === "encrypt";

  const run = async () => {
    setBusy(true); setError(""); setOutput("");
    try { setOutput(encrypt ? await encryptText(input, password, 76) : await decryptText(input, password)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Something went wrong."); }
    finally { setBusy(false); }
  };
  const switchMode = (next: Mode) => { setMode(next); setError(""); if (output) { setInput(output); setOutput(""); } };

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2 lg:items-start">
    <Panel>
      <PanelHeader as="div" title={<label htmlFor="cipher-input">{encrypt ? "Text to encrypt" : "Encrypted text"}</label>}>
        <button type="button" className={linkButton} disabled={!input} onClick={() => { setInput(""); setOutput(""); setError(""); }}>Clear</button>
      </PanelHeader>
      <div className="grid gap-4 p-4">
        <Segmented label="Action" value={mode} options={[["encrypt", <><Lock aria-hidden="true" />Encrypt</>], ["decrypt", <><LockOpen aria-hidden="true" />Decrypt</>]]} onChange={switchMode} />
        <textarea id="cipher-input" className={editorClasses({ height: "h-48", frame: "rounded-xl bg-transparent" })} spellCheck={false} value={input} onChange={(event) => { setInput(event.target.value); setOutput(""); }}
          placeholder={encrypt ? "Type the message to protect" : "Paste text that was encrypted with this tool"} />
        <Field label="Password" hint={encrypt ? "Share it separately from the encrypted text. A lost password can’t be recovered." : undefined}>
          <div className="flex gap-2">
            <input type={show ? "text" : "password"} value={password} autoComplete={encrypt ? "new-password" : "current-password"} onChange={(event) => { setPassword(event.target.value); setOutput(""); }}
              onKeyDown={(event) => { if (event.key === "Enter" && input && password && !busy) void run(); }} className="min-w-0 flex-1" />
            <button type="button" className={button("secondary")} aria-pressed={show} aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow(!show)}>{show ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}</button>
          </div>
        </Field>
        {encrypt && password && password.length < 10 && <p className={subtle}>Longer is stronger: four or more random words make a password that’s hard to guess and easy to remember.</p>}
        <button type="button" className={button("primary")} disabled={!input || !password || busy} onClick={() => { void run(); }}>
          {busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : encrypt ? <Lock aria-hidden="true" /> : <LockOpen aria-hidden="true" />}{busy ? (encrypt ? "Encrypting…" : "Decrypting…") : encrypt ? "Encrypt" : "Decrypt"}
        </button>
        {error && <Alert>{error}</Alert>}
      </div>
    </Panel>
    <Panel>
      <PanelHeader title={encrypt ? "Encrypted text" : "Decrypted text"}>
        <CopyButton text={output || null} />
        <button type="button" className={linkButton} disabled={!output} onClick={() => switchMode(encrypt ? "decrypt" : "encrypt")}><ArrowDownUp aria-hidden="true" />{encrypt ? "Test decrypting" : "Encrypt again"}</button>
        <button type="button" className={button("secondary")} disabled={!output} onClick={() => downloadText(output, "text/plain;charset=utf-8", encrypt ? "encrypted.txt" : "decrypted.txt")}>Download</button>
      </PanelHeader>
      <textarea aria-label={encrypt ? "Encrypted text" : "Decrypted text"} readOnly className={editorClass} value={output} placeholder={encrypt ? "The encrypted text appears here." : "The original text appears here."} />
      <p className={cx(subtle, "flex gap-2 border-t border-line px-4 py-2.5")}><ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />AES-256-GCM with a key derived from your password (PBKDF2, 600,000 rounds). Nothing leaves this device. Each encryption looks different, even for the same text.</p>
    </Panel>
  </div>;
}
