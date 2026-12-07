"use client";

import Link from "@/app/locale-link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { CircleCheck, Eye, EyeOff, FileUp, LoaderCircle, LockKeyhole, LockKeyholeOpen, ShieldCheck } from "lucide-react";
import { isPdfFile, toolPath } from "@/lib/tools";
import type { Tool } from "@/lib/tools";
import { fullPermissions, isRestricted, passwordNeeded, PasswordError, passwordStrength, protectPdf, randomPassword, readSecurity, unlockPdf } from "@/lib/pdf-security";
import type { Permissions, SecurityInfo } from "@/lib/pdf-security";
import { runQpdf } from "@/lib/qpdf";
import { Alert, button, cx, Field, linkButton, Panel, PanelHeader, Segmented, subtle } from "../ui";
import { FileDrop, useFileIntake } from "./file-intake";
import { downloadBlob } from "./workspace-panels";

type Slug = Extract<Tool, { kind: "pdf-security" }>["slug"];
type Need = "required" | "none" | "unencrypted";
type Opened = { name: string; bytes: Uint8Array; info: SecurityInfo; need: Need };
type Done = { info: SecurityInfo; need: Need; name: string };

const presets: Record<Slug, { title: string; formats: string; action: string }> = {
  "pdf-protect": { title: "Drop a PDF to protect it", formats: "Add a password with AES-256 encryption, and choose what readers may do.", action: "Protect and download" },
  "pdf-unlock": { title: "Drop a protected PDF", formats: "Remove the password and restrictions. You need the password, unless the file opens without one.", action: "Unlock and download" },
  "pdf-change-password": { title: "Drop a protected PDF", formats: "Replace its password or permissions. You need the current password.", action: "Save with new password" },
  "pdf-restrict": { title: "Drop a PDF to restrict it", formats: "Block printing, copying, or editing. An owner password protects the settings.", action: "Restrict and download" },
};
const permissionRows: [Exclude<keyof Permissions, "printing">, string][] = [
  ["copying", "Copy text and images"], ["editing", "Edit content"], ["commenting", "Comment and annotate"], ["forms", "Fill in forms"], ["assembly", "Insert, rotate, or delete pages"],
];

function describePermissions(permissions: Permissions) {
  const blocked = [
    permissions.printing === "none" ? "printing" : permissions.printing === "low" ? "high-quality printing" : "",
    ...permissionRows.filter(([key]) => !permissions[key]).map(([, label]) => label.toLowerCase()),
  ].filter(Boolean);
  return blocked.length ? "Blocks " + blocked.join(", ") + "." : "Everything is allowed.";
}

export function PdfSecurityTool({ tool }: { tool: Extract<Tool, { kind: "pdf-security" }> }) {
  const slug = tool.slug as Slug;
  const job = useRef(0);
  const [file, setFile] = useState<Opened | null>(null);
  const [opening, setOpening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [passwordWrong, setPasswordWrong] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [owner, setOwner] = useState("");
  const [bits, setBits] = useState<"256" | "128">("256");
  const [restrict, setRestrict] = useState(slug === "pdf-restrict");
  const [permissions, setPermissions] = useState<Permissions>(slug === "pdf-restrict" ? { ...fullPermissions, copying: false, editing: false } : fullPermissions);

  const choose = useCallback(async (picked: File) => {
    const ticket = ++job.current;
    setOpening(true);
    setError(""); setDone(null); setPasswordWrong(false); setCurrent("");
    try {
      if (!isPdfFile(picked)) throw new Error("Choose a file in PDF format.");
      const bytes = new Uint8Array(await picked.arrayBuffer());
      const info = await readSecurity(bytes);
      const need: Need = info.encrypted ? await passwordNeeded(runQpdf, bytes) : "unencrypted";
      if (job.current !== ticket) return;
      setFile({ name: picked.name, bytes, info, need });
      if (info.encrypted && (slug === "pdf-change-password" || slug === "pdf-restrict")) {
        setPermissions(info.permissions);
        setRestrict(info.restricted || slug === "pdf-restrict");
        if (info.algorithm === "AES 128-bit") setBits("128");
      }
    } catch (cause) {
      if (job.current === ticket) setError(cause instanceof Error ? cause.message : "The file could not be read.");
    } finally {
      if (job.current === ticket) setOpening(false);
    }
  }, [slug]);
  const intake = useFileIntake({ slug, accept: "application/pdf,.pdf", allows: isPdfFile, disabled: opening || busy, onFiles: ([picked]) => { void choose(picked); } });
  useEffect(() => () => { job.current++; }, []);

  if (!file) return <>
    <FileDrop tool={tool} intake={intake} action="Choose PDF" title={presets[slug].title} formats={presets[slug].formats}>
      {opening && <p role="status" className="inline-flex items-center gap-2 text-sm text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden="true" />Checking protection…</p>}
    </FileDrop>
    {error && <Alert className="mt-3">{error}</Alert>}
  </>;

  const base = file.name.replace(/\.pdf$/i, "").trim() || "document";
  const encrypted = file.info.encrypted;
  const needsCurrent = encrypted && file.need === "required";
  const setsPassword = slug === "pdf-protect" || slug === "pdf-change-password";
  const mismatch = setsPassword && confirm.length > 0 && password !== confirm;
  const effective = restrict ? permissions : fullPermissions;
  const blocked =
    (slug === "pdf-protect" && encrypted) || ((slug === "pdf-change-password" || slug === "pdf-unlock") && !encrypted);

  const missing = needsCurrent && !current ? "Enter the current password."
    : setsPassword && !password ? (slug === "pdf-change-password" ? "Enter a new password." : "Enter a password.")
    : setsPassword && password !== confirm ? "The passwords don’t match."
    : slug === "pdf-restrict" && !owner ? "Enter an owner password."
    : slug === "pdf-restrict" && !isRestricted(permissions) ? "Turn off at least one permission."
    : slug === "pdf-restrict" && owner && password && owner === password ? "Use a different owner password from the open password."
    : "";

  const submit = async () => {
    if (busy || blocked || missing) return;
    setBusy(true); setError(""); setPasswordWrong(false); setDone(null);
    try {
      const currentPassword = encrypted ? (needsCurrent ? current : "") : undefined;
      let output: Uint8Array;
      let suffix: string;
      if (slug === "pdf-unlock") {
        output = await unlockPdf(runQpdf, file.bytes, needsCurrent ? current : "");
        suffix = "-unlocked";
      } else {
        // Without its own owner password, a file that blocks actions gets a random one so readers can't simply lift the limits.
        const ownerPassword = owner || (isRestricted(effective) ? randomPassword() : password);
        output = await protectPdf(runQpdf, file.bytes, { userPassword: slug === "pdf-restrict" ? password : password, ownerPassword, permissions: effective, bits: Number(bits) as 256 | 128 }, currentPassword);
        suffix = slug === "pdf-restrict" ? "-restricted" : "-protected";
      }
      const info = await readSecurity(output);
      const need: Need = info.encrypted ? await passwordNeeded(runQpdf, output) : "unencrypted";
      const name = base + suffix + ".pdf";
      downloadBlob(new Blob([new Uint8Array(output)], { type: "application/pdf" }), name);
      setDone({ info, need, name });
    } catch (cause) {
      if (cause instanceof PasswordError) setPasswordWrong(true);
      else setError(cause instanceof Error ? cause.message : "The PDF could not be saved.");
    } finally { setBusy(false); }
  };

  const status = !encrypted ? { icon: <LockKeyholeOpen aria-hidden="true" />, label: "Not protected", detail: "Anyone can open, print, and copy this PDF." }
    : file.need === "required" ? { icon: <LockKeyhole aria-hidden="true" />, label: "Password to open", detail: file.info.algorithm + ". " + describePermissions(file.info.permissions) }
    : { icon: <ShieldCheck aria-hidden="true" />, label: "Opens freely, with restrictions", detail: file.info.algorithm + ". " + describePermissions(file.info.permissions) };

  return <div {...intake.dropTarget} className="grid gap-3">
    {intake.input}
    <Panel>
      <PanelHeader title={<span className="flex flex-wrap items-baseline gap-x-2"><span className="[overflow-wrap:anywhere]">{file.name}</span><span className="text-sm font-normal text-muted">{formatSize(file.bytes.length)}</span></span>}>
        <button type="button" className={linkButton} disabled={opening || busy} onClick={intake.pick}><FileUp aria-hidden="true" />Replace</button>
      </PanelHeader>
      <form className="grid max-w-3xl gap-4 p-4" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <div className={"flex items-start gap-3 rounded-xl bg-surface-2 p-3.5"}>
          <span className={cx("grid size-10 shrink-0 place-items-center rounded-lg [&_svg]:size-5", encrypted ? "bg-brand text-brand-ink" : "bg-surface text-muted")}>{status.icon}</span>
          <span><strong className="block">{status.label}</strong><span className="text-sm text-muted">{status.detail}</span></span>
        </div>

        {blocked ? <Alert tone="success">
          {slug === "pdf-protect" ? <>This PDF is already protected. Use <Link className="font-semibold underline underline-offset-4" href={toolPath("pdf-change-password")}>Change PDF Password</Link> to replace its password, or <Link className="font-semibold underline underline-offset-4" href={toolPath("pdf-unlock")}>Unlock PDF</Link> to remove it.</>
            : <>This PDF isn’t protected, so there’s nothing to {slug === "pdf-unlock" ? "unlock" : "change"}. <Link className="font-semibold underline underline-offset-4" href={toolPath("pdf-protect")}>Protect PDF</Link> adds a password.</>}
        </Alert> : <>
          {needsCurrent && <PasswordField label="Current password" value={current} autoComplete="current-password" invalid={passwordWrong}
            hint={passwordWrong ? <span className="font-semibold text-danger">That password isn’t correct. Check the spelling and capital letters.</span> : "Either the open password or the owner password works."}
            onChange={(value) => { setCurrent(value); setPasswordWrong(false); }} />}
          {slug === "pdf-unlock" && file.need === "none" && <p className="text-sm">This file opens without a password, so its restrictions can be removed directly.</p>}

          {setsPassword && <div className="grid gap-3 sm:grid-cols-2">
            <PasswordField label={slug === "pdf-change-password" ? "New password" : "Password"} value={password} autoComplete="new-password" onChange={setPassword} />
            <PasswordField label="Confirm password" value={confirm} autoComplete="new-password" invalid={mismatch} onChange={setConfirm}
              hint={mismatch ? <span className="font-semibold text-danger">The passwords don’t match.</span> : undefined} />
            {password && <Strength password={password} />}
          </div>}

          {slug !== "pdf-unlock" && <>
            {slug !== "pdf-restrict" && <label className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={restrict} onChange={(event) => setRestrict(event.target.checked)} />Restrict what readers can do</label>}
            {restrict && <fieldset className="grid gap-3 rounded-xl border border-line p-3.5">
              <legend className="px-1 text-sm font-semibold">Readers may</legend>
              <Field label="Print"><select value={permissions.printing} onChange={(event) => setPermissions({ ...permissions, printing: event.target.value as Permissions["printing"] })}>
                <option value="high">At full quality</option><option value="low">At low quality only</option><option value="none">Not at all</option>
              </select></Field>
              <div className="grid gap-x-4 sm:grid-cols-2">
                {permissionRows.map(([key, label]) => <label key={key} className="inline-flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={permissions[key]} onChange={(event) => setPermissions({ ...permissions, [key]: event.target.checked })} />{label}</label>)}
              </div>
              <p className={subtle}>Screen readers always keep access, so the document stays accessible.</p>
            </fieldset>}
            {slug === "pdf-restrict" ? <div className="grid gap-3 sm:grid-cols-2">
              <PasswordField label="Owner password" value={owner} autoComplete="new-password" onChange={setOwner} hint="Needed to change these settings later." />
              <PasswordField label="Open password (optional)" value={password} autoComplete="new-password" onChange={setPassword} hint="Leave empty so anyone can open and read it." />
            </div> : restrict && <PasswordField label="Owner password (optional)" value={owner} autoComplete="new-password" onChange={setOwner}
              hint="Lets you change the permissions later. If empty, a random one is used." />}
            <div className="grid gap-1.5">
              <Segmented label="Encryption" value={bits} options={[["256", "AES-256"], ["128", "AES-128"]]} onChange={setBits} />
              <span className="text-[0.82rem] text-muted">{bits === "256" ? "Recommended. Works in every current PDF reader." : "Only for very old readers, such as Acrobat 7 to 8."}</span>
            </div>
          </>}

          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" className={button("primary")} disabled={busy || Boolean(missing)}>
              {busy ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : slug === "pdf-unlock" ? <LockKeyholeOpen aria-hidden="true" /> : <LockKeyhole aria-hidden="true" />}{presets[slug].action}
            </button>
            {missing && !busy && <span className="text-sm text-muted">{missing}</span>}
          </div>
        </>}

        {error && <Alert>{error}</Alert>}
        {done && <Alert tone="success"><span className="inline-flex items-start gap-1.5"><CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" /><span>
          Saved {done.name} and checked it: {!done.info.encrypted ? "it opens without a password and has no restrictions."
            : (done.need === "required" ? "it needs the password to open" : "it opens without a password") + ", " + done.info.algorithm + ". " + describePermissions(done.info.permissions)}
        </span></span></Alert>}
        <p className={subtle}>Encryption runs in this browser with qpdf. Your file and passwords are never uploaded or stored. Some viewers ignore permission settings, so use a password to open for anything truly private.</p>
      </form>
    </Panel>
  </div>;
}

function formatSize(bytes: number) {
  return bytes < 1048576 ? (bytes / 1024).toFixed(1) + " KB" : (bytes / 1048576).toFixed(2) + " MB";
}

function PasswordField({ label, value, onChange, hint, invalid, autoComplete }: { label: string; value: string; onChange: (value: string) => void; hint?: ReactNode; invalid?: boolean; autoComplete: string }) {
  const [visible, setVisible] = useState(false);
  const id = useId();
  return <div className="grid min-w-0 content-start gap-1.5 text-sm font-semibold">
    <label htmlFor={id}>{label}</label>
    <div className="relative">
      <input id={id} type={visible ? "text" : "password"} value={value} autoComplete={autoComplete} spellCheck={false} aria-invalid={invalid || undefined}
        aria-describedby={hint ? id + "-hint" : undefined} onChange={(event) => onChange(event.target.value)} className="w-full pr-12 font-normal" />
      <button type="button" aria-label={(visible ? "Hide " : "Show ") + label.toLowerCase()} aria-pressed={visible} onClick={() => setVisible(!visible)}
        className="absolute inset-y-0 right-0 grid w-11 place-items-center text-muted hover:text-ink [&_svg]:size-[1.1rem]">{visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}</button>
    </div>
    {hint && <span id={id + "-hint"} className="text-[0.82rem] font-normal text-muted">{hint}</span>}
  </div>;
}

function Strength({ password }: { password: string }) {
  const score = passwordStrength(password);
  const labels = ["Very weak", "Weak", "Fair", "Good", "Strong"];
  const colors = ["bg-danger", "bg-danger", "bg-amber-500", "bg-emerald-500", "bg-emerald-600"];
  return <div className="grid gap-1 sm:col-span-2" aria-live="polite">
    <div className="flex gap-1" aria-hidden="true">{[0, 1, 2, 3].map((index) => <span key={index} className={cx("h-1.5 flex-1 rounded-full", index < Math.max(1, score) ? colors[score] : "bg-surface-2")} />)}</div>
    <span className="text-[0.82rem] text-muted">Strength: <strong className="text-ink">{labels[score]}</strong>{score < 3 ? ". Longer passwords with mixed characters are much harder to guess." : ""}</span>
  </div>;
}
