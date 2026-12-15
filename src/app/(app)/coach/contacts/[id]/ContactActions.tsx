"use client";
import { useState, useTransition } from "react";
import { makeLead, resubscribeContact, saveContact, setTags, unsubscribeContact } from "../actions";

const input = "min-h-10 w-full rounded-xl border border-border bg-[#141414] px-3 text-[15px] text-white outline-none focus:border-accent";

/** December 14: what he can change on a card: name and phone, tags, put her in Leads, on or off the email list. */
export default function ContactActions({ id, tags, subscribed, hasEmail, isLead, first, last, phone }: {
  id: string; tags: string[]; subscribed: boolean; hasEmail: boolean; isLead: boolean; first: string; last: string; phone: string;
}) {
  const [f, setF] = useState({ first, last, phone });
  const [editing, setEditing] = useState(false);
  const [t, setT] = useState(tags);
  const [newTag, setNewTag] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const run = (fn: () => Promise<{ error?: string } | { ok: boolean }>) => start(async () => { const r = await fn(); setErr("error" in r && r.error ? r.error : null); });

  return (
    <div className="space-y-3 rounded-2xl border border-border p-3">
      <div className="flex flex-wrap gap-2 text-[13px]">
        <button type="button" onClick={() => setEditing((v) => !v)} className="rounded-lg border border-border px-2.5 py-1.5">Edit name / phone</button>
        {!isLead && <button type="button" disabled={busy} onClick={() => run(() => makeLead(id))} className="rounded-lg border border-accent px-2.5 py-1.5 text-accent">Add to Leads</button>}
        {hasEmail && subscribed && <button type="button" disabled={busy} onClick={() => { if (confirm("Take her off your email list?")) run(() => unsubscribeContact(id)); }} className="rounded-lg border border-border px-2.5 py-1.5">Unsubscribe</button>}
        {hasEmail && !subscribed && <button type="button" disabled={busy} onClick={() => { if (confirm("Put her back on your email list? Only do this if she asked to be.")) run(() => resubscribeContact(id)); }} className="rounded-lg border border-border px-2.5 py-1.5">Resubscribe (she asked)</button>}
      </div>
      {editing && (
        <div className="grid gap-2 sm:grid-cols-3">
          <input className={input} value={f.first} onChange={(e) => setF({ ...f, first: e.target.value })} placeholder="First name" aria-label="First name" />
          <input className={input} value={f.last} onChange={(e) => setF({ ...f, last: e.target.value })} placeholder="Last name" aria-label="Last name" />
          <input className={input} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="Phone" aria-label="Phone" />
          <button type="button" disabled={busy} onClick={() => run(async () => { const r = await saveContact(id, f); setEditing(false); return r; })} className="min-h-10 rounded-xl bg-accent font-semibold text-black sm:col-span-3">Save</button>
        </div>
      )}
      <div className="space-y-2">
        <p className="text-[13px] text-dim">Tags</p>
        <div className="flex flex-wrap gap-1.5">
          {t.map((x) => (
            <button key={x} type="button" title="Remove" disabled={busy} onClick={() => { const next = t.filter((y) => y !== x); setT(next); run(() => setTags(id, next)); }} className="rounded-full border border-border px-2 py-0.5 text-[12px]">{x} ✕</button>
          ))}
          {!t.length && <span className="text-[13px] text-dim">No tags.</span>}
        </div>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const v = newTag.trim().toLowerCase(); if (!v) return; const next = [...new Set([...t, v])]; setT(next); setNewTag(""); run(() => setTags(id, next)); }}>
          <input className={input} value={newTag} onChange={(e) => setNewTag(e.target.value)} placeholder="Add a tag" aria-label="Add a tag" />
          <button className="min-h-10 shrink-0 rounded-xl border border-border px-3 text-[14px]">Add</button>
        </form>
      </div>
      {err && <p className="text-[13px] text-[#ff6b6b]">{err}</p>}
    </div>
  );
}
