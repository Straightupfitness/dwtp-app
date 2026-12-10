"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { photoTakenAt } from "@/lib/exif";
import { useDictation } from "@/lib/useDictation";
import { createClient } from "@/lib/supabase/client";
import { shrinkImage } from "@/lib/image";
import { parseQty, scaleExtras, sumExtras, totals, type FoodItem } from "@/lib/food";
import { saveMeal, updateMeal, deleteGoTo, updateGoTo, uploadFoodPhoto, saveGoTo } from "./actions";
import { EDIT_EVENT, type MealToEdit } from "./EditMeal";
import FoodSearch from "./FoodSearch";
import NumberField from "@/components/NumberField";
import BarcodeScanner from "./BarcodeScanner";

type Slot = "meal_1" | "meal_2" | "meal_3" | "other";
const SLOTS: { v: Slot; label: string }[] = [{ v: "meal_1", label: "Meal 1" }, { v: "meal_2", label: "Meal 2" }, { v: "meal_3", label: "Meal 3" }, { v: "other", label: "Other" }];
export type GoTo = { id: string; name: string; items: FoodItem[]; photo?: string | null };

const toDataUrl = (b: Blob) => new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(b); });
const Cam = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>;
const Mic = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>;
const Spark = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#f5a623" strokeWidth="2" strokeLinecap="round" aria-hidden="true" className="mt-0.5 shrink-0"><path d="M12 3l1.8 4.6L18.5 9l-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4z" /><path d="M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" /></svg>;

const fmtQty = (n: number) => (Math.abs(n - Math.round(n)) < 0.01 ? String(Math.round(n)) : String(Math.round(n * 100) / 100));
/** The same food, k times as much: every number scales together. */
function scaleItem(base: FoodItem, k: number, amount: string): FoodItem {
  const r1 = (x: number) => Math.round(x * k * 10) / 10;
  return { ...base, amount, calories: Math.round(base.calories * k), protein_g: r1(base.protein_g), fiber_g: r1(base.fiber_g), potassium_mg: Math.round(base.potassium_mg * k), ...scaleExtras(base, k) };
}

export default function MealLogger({ userId, defaultSlot, goTos, day, isToday, myFoods = [] }: { userId: string; defaultSlot: Slot; goTos: GoTo[]; day: string; isToday: boolean; myFoods?: FoodItem[] }) {
  // Logging on a past day she's looking at: start at noon that day (she can change the time).
  const defaultWhen = () => (isToday ? null : new Date(`${day}T12:00:00`));
  const [mode, setMode] = useState<"home" | "describe" | "review">("home");
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [photoGone, setPhotoGone] = useState(false); // November 19: she removed the photo while editing a meal
  const [text, setText] = useState("");
  const [slot, setSlot] = useState<Slot>(defaultSlot);
  const [items, setItems] = useState<FoodItem[]>([]);
  const [notes, setNotes] = useState("");
  const [comment, setComment] = useState<string | null>(null); // November 20: her own comment on the meal (null = closed)
  const [savedId, setSavedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [adder, setAdder] = useState<"type" | "search" | "scan" | "own">("type");
  const [when, setWhen] = useState<Date | null>(defaultWhen); // null = now
  const [extra, setExtra] = useState("");
  const [saveAs, setSaveAs] = useState<string | null>(null);
  const [busy, setBusy] = useState<"" | "estimating" | "adding" | "saving">("");
  const [error, setError] = useState("");
  const [manage, setManage] = useState(false);
  const [favOpen, setFavOpen] = useState(false); // November 20: the ★ Favorites drop-down
  const [editId, setEditId] = useState<string | null>(null); // set when she's changing a meal she already saved
  const [favEdit, setFavEdit] = useState<GoTo | null>(null); // November 7: changing a favorite's foods
  const voice = useRef(false);
  // November 11: a big batch (soup, chili, casserole): she adds everything that went in the pot, says how many
  // servings it makes and how much she ate; her portion is logged, and one serving is saved as a favorite.
  const [batch, setBatch] = useState<{ name: string; servings: string; ate: number } | null>(null);

  // "Edit" on a saved meal opens it here, with its foods, meal, time and photo.
  useEffect(() => {
    const open = (e: Event) => {
      const m = (e as CustomEvent<MealToEdit>).detail;
      setEditId(m.id); setItems(m.items); setSlot(m.slot); setWhen(new Date(m.eatenAt)); setPreview(m.photoUrl); setPhoto(null); setPhotoGone(false); setComment(m.note ?? null);
      setSavedId(null); setText(""); setNotes(""); setSaveAs(null); setEditing(null); setExtra(""); setError(""); setAdder("type"); setMode("review");
    };
    window.addEventListener(EDIT_EVENT, open);
    return () => window.removeEventListener(EDIT_EVENT, open);
  }, []);

  function reset() {
    setMode("home"); setAdder("type"); setWhen(defaultWhen()); setPhoto(null); setPreview(null); setPhotoGone(false); setText(""); setItems([]); setNotes(""); setComment(null); setSavedId(null);
    setEditing(null); setExtra(""); setSaveAs(null); setError(""); voice.current = false; setSlot(defaultSlot); setEditId(null); setFavEdit(null); setBatch(null);
  }
  async function estimate(image: Blob | null, description: string) {
    setMode("review"); setBusy("estimating"); setError("");
    try {
      const res = await fetch("/api/food/analyze", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ image: image ? await toDataUrl(image) : undefined, text: description }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setItems(data.items ?? []); setNotes(data.notes ?? "");
      if (!data.items?.length) setError("I couldn't find food in that. Add the items below.");
    } catch (e) { setError((e as Error).message || "Something went wrong."); }
    setBusy("");
  }
  async function onPhoto(f?: File) {
    if (!f) return;
    // Show the "reading your meal" screen right away, so she knows the photo arrived.
    setError(""); setMode("review"); setBusy("estimating");
    try {
      // A photo from her library: log it at the time she took it (if it's from the last week).
      const taken = await photoTakenAt(f).catch(() => null);
      setWhen(taken && Date.now() - taken.getTime() > 10 * 60_000 && Date.now() - taken.getTime() < 7 * 86_400_000 ? taken : defaultWhen());
      const small = await shrinkImage(f, 1024, 0.8);
      setPhoto(small); setPreview(URL.createObjectURL(small));
      estimate(small, "");
    } catch {
      setBusy(""); setError("That photo couldn't be opened. Try again, or pick it from your photos.");
    }
  }
  /** November 19: a picture for a meal she typed (or is editing). It's only attached: the foods she entered stay as they are. */
  async function attachPhoto(f?: File) {
    if (!f) return;
    const small = await shrinkImage(f, 1024, 0.8);
    setPhoto(small); setPreview(URL.createObjectURL(small)); setPhotoGone(false);
  }
  const dictation = useDictation((t) => { voice.current = true; setText(t); });
  const listening = dictation.listening;
  function toggleVoice() { dictation.toggle(text); }
  const noteDictation = useDictation((t) => setComment(t));
  async function addTyped() {
    if (!extra.trim()) return;
    setBusy("adding"); setError("");
    try {
      const res = await fetch("/api/food/analyze", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: extra }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      if (!data.items?.length) throw new Error("Couldn't find that food. Try wording it differently.");
      setItems((l) => [...l, ...data.items]); setExtra("");
    } catch (e) { setError((e as Error).message); }
    setBusy("");
  }
  const potServings = batch ? Math.max(1, Number(batch.servings) || 0) : 1;
  const batchReady = !batch || (batch.name.trim() !== "" && Number(batch.servings) >= 1);
  const potItem = (k: number, amount: string): FoodItem => {
    const t0 = totals(items);
    const r1 = (x: number) => Math.round(x * 10) / 10;
    return { name: batch!.name.trim(), amount, calories: Math.round(t0.calories * k), protein_g: r1(t0.protein_g * k), fiber_g: r1(t0.fiber_g * k), potassium_mg: Math.round(t0.potassium_mg * k), ...scaleExtras(sumExtras(items), k) };
  };
  const servingsText = (n: number) => `${fmtQty(n)} serving${n === 1 ? "" : "s"}`;
  async function saveBatchFavorite() {
    if (!batch) return;
    await saveGoTo(`${batch.name.trim()} (1 serving)`, [potItem(1 / potServings, "1 serving")]);
  }

  /**
   * November 11 (Claudia: "sometimes my meal pictures don't show, even though the meal is logged"): the upload used to
   * fail silently (often an expired sign-in after the app sat in the background). Now it refreshes her sign-in, tries
   * three times, then goes through the server; and if it still can't, she's told instead of the photo vanishing.
   */
  async function uploadPhoto(p: Blob): Promise<string | null> {
    const sb = createClient();
    const path = `${userId}/${crypto.randomUUID()}.jpg`;
    for (let i = 0; i < 3; i++) {
      try {
        await fetch("/api/auth/keepalive", { cache: "no-store" }).catch(() => {}); // the server renews her sign-in if needed
        const { error: e } = await sb.storage.from("food-photos").upload(path, p, { contentType: "image/jpeg", upsert: true });
        if (!e) return path;
      } catch {}
      await new Promise((r) => setTimeout(r, 600 * (i + 1)));
    }
    try {
      const fd = new FormData();
      fd.append("photo", p, "meal.jpg");
      const r = await uploadFoodPhoto(fd);
      if (r.path) return r.path;
    } catch {}
    return null;
  }
  const [notice, setNotice] = useState("");
  const alert0 = (m: string) => setNotice(m);

  async function save() {
    setBusy("saving"); setError(""); setNotice("");
    if (favEdit) {
      const r = await updateGoTo(favEdit.id, { items });
      setBusy("");
      if (r?.error) setError(r.error); else reset();
      return;
    }
    if (editId) {
      const newPath = photo ? await uploadPhoto(photo) : null;
      const r = await updateMeal(editId, { items, mealSlot: slot, eatenAt: when ? when.toISOString() : null, saveAs, note: comment ?? "",
        ...(newPath ? { photoPath: newPath } : photoGone ? { photoPath: null } : {}) });
      setBusy("");
      if (r?.error) { setError(r.error); return; }
      reset();
      if (photo && !newPath) alert0("Your changes are saved, but the photo didn't upload. Check your connection and try again.");
      return;
    }
    const photoPath = photo ? await uploadPhoto(photo) : null;
    const logItems = batch ? [potItem(batch.ate / potServings, `${servingsText(batch.ate)} (the pot makes ${potServings})`)] : items;
    const r = await saveMeal({ items: logItems, mealSlot: slot, eatenAt: when ? when.toISOString() : null, source: savedId ? "saved_meal" : photo ? "photo" : voice.current ? "voice" : "text",
      description: batch ? `${batch.name.trim()}: ${items.map((i) => `${i.amount} ${i.name}`).join(", ")}` : text, photoPath, savedMealId: savedId, saveAs: batch ? null : saveAs, note: comment });
    setBusy("");
    if (r?.error) { setError(r.error); return; }
    if (batch) await saveBatchFavorite();
    reset();
    if (photo && !photoPath) alert0("Your meal is saved, but the photo didn't upload. Check your connection and use Edit to add it again if you'd like.");
  }
  // The food as it was when she opened it to edit: amount changes scale from this, so numbers never drift.
  const base = useRef<FoodItem | null>(null);
  const openItem = (i: number | null) => { base.current = i === null ? null : items[i]; setEditing(i); };
  const edit = (i: number, k: keyof FoodItem, v: string) => {
    if (k === "amount" && base.current) {
      // "6 oz" → "8 oz": calories, protein, fiber and potassium follow (October 29 feedback).
      const was = parseQty(base.current.amount), now = parseQty(v);
      if (was && now && was.unit === now.unit) { const b = base.current; setItems((l) => l.map((it, j) => (j === i ? scaleItem(b, now.n / was.n, v) : it))); return; }
    }
    if (k !== "amount" && k !== "name") base.current = null; // she typed her own numbers: those win
    setItems((l) => l.map((it, j) => (j === i ? { ...it, [k]: k === "name" || k === "amount" ? v : Number(v) } : it)));
  };
  /** Servings buttons: ½×, 1×, 1½×, 2× of the amount she opened it with. */
  const times = (i: number, k: number) => {
    const b = base.current ?? items[i];
    base.current = b;
    const q = parseQty(b.amount);
    const amount = q ? `${fmtQty(q.n * k)} ${q.rest}`.trim() : k === 1 ? b.amount : `${fmtQty(k)} × ${b.amount}`;
    setItems((l) => l.map((it, j) => (j === i ? scaleItem(b, k, amount) : it)));
  };

  const slotLabel = SLOTS.find((s) => s.v === slot)!.label;
  const input = "min-h-11 w-full rounded-lg border border-[#2a2a2a] bg-bg px-3 text-base text-text outline-none focus:border-accent";

  if (mode === "home") {
    return (
      <div className="space-y-2">
        <p className="text-[13px] text-[#a8a8a8]">Add <b className="text-text">{slotLabel}</b></p>
        <div className="grid grid-cols-3 gap-2">
          <label className="flex min-h-[118px] cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl bg-accent px-2 text-center text-black">
            <Cam /><span className="text-base font-semibold">Snap it</span>
            <span className="text-[11px] leading-tight text-black/70">Take a picture, or pick one from your photos.</span>
            <input type="file" accept="image/*" className="hidden" onChange={(e) => { void onPhoto(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          <button type="button" onClick={() => setMode("describe")} className="flex min-h-[118px] flex-col items-center justify-center gap-1 rounded-2xl border border-accent bg-card px-2 text-center">
            <span className="text-accent"><Mic /></span><span className="text-base font-semibold">Say it</span>
            <span className="text-[11px] leading-tight text-[#a8a8a8]">Speak in what you ate.</span>
          </button>
          <button type="button" onClick={() => { setItems([]); setSavedId(null); setText(""); setNotes(""); setPhoto(null); setPreview(null); setAdder("search"); setMode("review"); }}
            className="flex min-h-[118px] flex-col items-center justify-center gap-1 rounded-2xl border border-[#2a2a2a] bg-card px-2 text-center">
            <span className="text-accent"><Pencil /></span><span className="text-base font-semibold">Manual</span>
            <span className="text-[11px] leading-tight text-[#a8a8a8]">Your usual foods, or search, one by one.</span>
          </button>
        </div>
        {/* November 20 (Michael): ★ Favorites opens a drop-down with all of them, one under the other, with their picture. */}
        {goTos.length > 0 ? (
          <div className="overflow-hidden rounded-2xl border border-[#2a2a2a] bg-card">
            <div className="flex items-center">
              <button type="button" onClick={() => { setFavOpen(!favOpen); if (favOpen) setManage(false); }} aria-expanded={favOpen}
                className="flex min-h-12 flex-1 items-center gap-2 px-3.5 text-left">
                <span className="text-[14px] font-semibold text-accent">★ Favorites</span>
                <span className="text-[12px] text-dim">{goTos.length}</span>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#a8a8a8" strokeWidth="2" aria-hidden="true" className={`ml-auto transition-transform ${favOpen ? "rotate-180" : ""}`}><path d="M6 9l6 6 6-6" /></svg>
              </button>
              {favOpen && <button type="button" onClick={() => setManage(!manage)} className="min-h-12 px-3.5 text-[13px] text-dim">{manage ? "Done" : "Edit"}</button>}
            </div>
            {favOpen && !manage && (
              <ul className="max-h-[60dvh] divide-y divide-border overflow-y-auto border-t border-border">
                {goTos.map((g) => {
                  const t = totals(g.items);
                  return (
                    <li key={g.id}>
                      <button type="button" onClick={() => { setItems(g.items); setSavedId(g.id); setText(g.name); setNotes(""); setFavOpen(false); setMode("review"); }}
                        className="flex min-h-16 w-full items-center gap-3 px-3 py-2 text-left active:bg-white/5">
                        {g.photo
                          // eslint-disable-next-line @next/next/no-img-element -- signed Supabase URL
                          ? <img src={g.photo} alt="" className="size-12 shrink-0 rounded-lg object-cover" />
                          : <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-[#1f1708] text-lg text-accent" aria-hidden="true">★</span>}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-semibold">{g.name}</span>
                          <span className="block truncate text-[12px] text-dim">{Math.round(t.calories)} kcal · {Math.round(t.protein_g)} g protein · {g.items.map((i) => i.name).join(", ")}</span>
                        </span>
                        <span className="shrink-0 text-xl text-accent" aria-hidden="true">+</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : <p className="py-1 text-xs text-dim">★ Save a meal as a favorite (like your daily breakfast) to log it again with one tap.</p>}
        {manage && (
          <div className="space-y-1.5">
            <ul className="divide-y divide-border rounded-xl border border-border">
              {goTos.map((g) => (
                <FavoriteRow key={g.id} g={g} onFoods={() => { setFavEdit(g); setItems(g.items); setSavedId(null); setText(""); setNotes(""); setSaveAs(null); setEditing(null); setError(""); setAdder("type"); setMode("review"); }} />
              ))}
            </ul>
            <p className="text-[11px] text-dim">To log a favorite on another day, go to that day (the arrows at the top) and tap it there, or tap it here and change &ldquo;Eaten&rdquo;.</p>
          </div>
        )}
        {error && <p className="text-sm text-[var(--red)]">{error}</p>}
        {notice && <p className="rounded-xl border border-[#3a2f12] bg-[#1a150a] p-2.5 text-[13px] text-[#e7d3a8]">{notice}</p>}
      </div>
    );
  }

  if (mode === "describe") {
    return (
      <div className="space-y-3 rounded-2xl border border-border bg-card p-3.5">
        <p className="font-semibold">What did you eat?</p>
        <div className="flex gap-2">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} autoFocus aria-label="Describe your meal"
            placeholder="e.g. 2 eggs, 1 slice sourdough with butter, black coffee"
            className="flex-1 rounded-xl border border-[#2a2a2a] bg-bg p-3 text-base outline-none focus:border-accent" />
          <button type="button" onClick={toggleVoice} aria-label={listening ? "Stop listening" : "Speak your meal"}
            className={`grid w-14 place-items-center rounded-xl border ${listening ? "border-accent bg-accent/20 text-accent" : "border-[#2a2a2a] text-text"}`}><Mic /></button>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={reset} className="min-h-12 flex-1 rounded-xl border border-border">Cancel</button>
          <button type="button" disabled={!text.trim()} onClick={() => { if (listening) toggleVoice(); estimate(null, text); }} className="min-h-12 flex-1 rounded-xl bg-accent font-semibold text-black disabled:opacity-40">Estimate</button>
        </div>
        {(error || dictation.error) && <p className="text-sm text-[var(--red)]">{error || dictation.error}</p>}
      </div>
    );
  }

  const t = batch && Number(batch.servings) >= 1 ? totals([potItem(batch.ate / potServings, "")]) : totals(items);
  return (
    <div className="fixed inset-0 z-30 flex flex-col bg-bg">
      <div className="mx-auto flex w-full max-w-md items-center justify-between px-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <button type="button" onClick={reset} className="flex min-h-11 items-center gap-1 px-2 text-[15px] text-[#a8a8a8]">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>Back
        </button>
        <p className="font-[family-name:var(--font-display)] text-lg uppercase">{favEdit ? "Edit favorite" : editId ? "Edit your meal" : "Check your meal"}</p>
        <span className="w-16" />
      </div>

      <div className="mx-auto w-full max-w-md flex-1 space-y-3.5 overflow-y-auto px-4 pb-4 pt-1">
        {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
        {preview && <img src={preview} alt="Your meal" className="max-h-44 w-full rounded-[18px] object-cover" />}
        {/* November 19 (Michael): add a picture to a meal she typed, spoke or searched, or change it. */}
        {!favEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full border border-[#3a3a3a] px-3.5 text-[13px] font-semibold text-[#cfcfcf]">
              📷 {preview ? "Change photo" : "Add a photo"}
              <input type="file" accept="image/*" className="hidden" onChange={(e) => { void attachPhoto(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
            {preview && <button type="button" onClick={() => { setPhoto(null); setPreview(null); if (editId) setPhotoGone(true); }} className="min-h-10 px-2 text-[13px] text-dim underline">Remove photo</button>}
            {!preview && <span className="text-[12px] text-dim">Optional. Your foods stay as you entered them.</span>}
          </div>
        )}

        {favEdit ? <p className="rounded-[14px] border border-border bg-card p-3 text-[13px] text-[#a8a8a8]">Changing your favorite <b className="text-text">{favEdit.name}</b>. Add, remove or change foods, then save. Meals you already logged stay the same.</p> : <>
        <div className="grid grid-cols-4 gap-1 rounded-[14px] border border-border bg-card p-1">
          {SLOTS.map((s) => (
            <button key={s.v} type="button" onClick={() => setSlot(s.v)} aria-pressed={slot === s.v}
              className={`min-h-10 rounded-[10px] text-[13px] ${slot === s.v ? "bg-accent font-semibold text-black" : "text-dim"}`}>{s.label}</button>
          ))}
        </div>

        <WhenPicker when={when} onChange={setWhen} />
        </>}

        {busy === "estimating" && <p className="rounded-[14px] border border-border bg-card p-4 text-center text-sm text-[#a8a8a8]">Estimating your meal…</p>}
        {notes && (
          <div className="flex gap-2.5 rounded-[14px] border border-[#2b2418] bg-[#161310] p-3">
            <Spark /><p className="text-[13px] leading-relaxed text-[#d9c9a8]">{notes} Change anything that&apos;s off.</p>
          </div>
        )}

        {!items.length && busy !== "estimating" && (
          <p className="rounded-[14px] border border-dashed border-[#2a2a2a] p-4 text-center text-sm text-[#a8a8a8]">Add each ingredient below. Search the food database, scan a barcode, or type it in.</p>
        )}

        {items.length > 0 && (
          <div className="divide-y divide-border rounded-2xl border border-border bg-card px-3.5">
            {items.map((it, i) => editing === i ? (
              <div key={i} className="space-y-2 py-3">
                <div className="flex gap-2">
                  <input value={it.name} onChange={(e) => edit(i, "name", e.target.value)} aria-label="Food" className={input} />
                  <input value={it.amount} onChange={(e) => edit(i, "amount", e.target.value)} aria-label="Amount" className={`${input} w-28`} />
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-dim">Servings</span>
                  {([[0.5, "½×"], [1, "1×"], [1.5, "1½×"], [2, "2×"], [3, "3×"]] as const).map(([k, l]) => (
                    <button key={k} type="button" onClick={() => times(i, k)} className="min-h-9 flex-1 rounded-lg border border-[#2a2a2a] text-[13px]">{l}</button>
                  ))}
                </div>
                <p className="-mt-0.5 text-[11px] text-dim">Change the amount (6 oz → 8 oz) and every number below changes with it.</p>
                <div className="grid grid-cols-4 gap-2">
                  {([["calories", "kcal"], ["protein_g", "protein g"], ["fiber_g", "fiber g"], ["potassium_mg", "K mg"]] as const).map(([k, l]) => (
                    <label key={k} className="text-[11px] text-dim">{l}
                      <NumberField value={Number(it[k]) || 0} onChange={(n) => edit(i, k, String(n))} className={`${input} mt-1 px-2 text-sm`} />
                    </label>
                  ))}
                </div>
                {/* December 10: fats and carbs with their parts. */}
                <div className="grid grid-cols-3 gap-2">
                  {([["fat_g", "fat g"], ["sat_fat_g", "saturated g"], ["unsat_fat_g", "unsaturated g"], ["trans_fat_g", "trans g"], ["carbs_g", "carbs g"], ["sugar_g", "sugars g"]] as const).map(([k, l]) => (
                    <label key={k} className="text-[11px] text-dim">{l}
                      <NumberField value={Number(it[k]) || 0} onChange={(n) => edit(i, k, String(n))} className={`${input} mt-1 px-2 text-sm`} />
                    </label>
                  ))}
                </div>
                <div className="flex justify-between">
                  <button type="button" onClick={() => { setItems(items.filter((_, j) => j !== i)); openItem(null); }} className="min-h-10 text-sm text-[var(--red)]">Remove</button>
                  <button type="button" onClick={() => openItem(null)} className="min-h-10 text-sm font-semibold text-accent">Done</button>
                </div>
              </div>
            ) : (
              <button key={i} type="button" onClick={() => openItem(i)} className="flex min-h-[58px] w-full items-center gap-2.5 text-left">
                <span className="flex-1"><span className="block text-[15px] font-medium">{it.name}</span><span className="block text-xs text-dim">{it.amount}</span></span>
                <span className="text-right"><span className="block text-sm font-semibold">{Math.round(it.calories)}</span><span className="block text-xs text-[#a8a8a8]">{it.protein_g} g protein</span></span>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8a8a8a" strokeWidth="2" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z" /></svg>
              </button>
            ))}
          </div>
        )}

        {busy !== "estimating" && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-4 gap-1 rounded-[14px] border border-border bg-card p-1">
              {([["type", "Type it"], ["search", myFoods.length ? "My foods" : "Search"], ["scan", "Barcode"], ["own", "From label"]] as const).map(([v, l]) => (
                <button key={v} type="button" onClick={() => setAdder(v)} aria-pressed={adder === v}
                  className={`min-h-10 rounded-[10px] text-[13px] ${adder === v ? "bg-[#2a2a2a] font-semibold text-text" : "text-dim"}`}>{l}</button>
              ))}
            </div>
            {adder === "type" && (
              <div className="flex gap-2">
                <input value={extra} onChange={(e) => setExtra(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addTyped(); }}
                  placeholder={items.length ? "Missed something? e.g. 1 tbsp butter" : "e.g. 6 oz salmon"} aria-label="Add a food by typing it"
                  className="min-h-12 flex-1 rounded-xl border border-[#2a2a2a] bg-card px-4 text-[15px] outline-none focus:border-accent" />
                <button type="button" disabled={busy !== "" || !extra.trim()} onClick={addTyped} className="min-h-12 rounded-xl border border-accent px-4 font-semibold text-accent disabled:opacity-40">{busy === "adding" ? "…" : "Calculate"}</button>
              </div>
            )}
            {adder === "type" && <p className="-mt-1 text-[11px] text-dim">Type a food and how much, then tap Calculate. The numbers fill in for you.</p>}
            {adder === "own" && <OwnNumbers onAdd={(it) => setItems((l) => [...l, it])} />}
            {adder === "search" && <FoodSearch mine={myFoods} onAdd={(it) => setItems((l) => [...l, it])} />}
            {adder === "scan" && <BarcodeScanner onAdd={(it) => setItems((l) => [...l, it])} onClose={() => setAdder("type")} />}
          </div>
        )}

        {!favEdit && !editId && !savedId && (
          <div className={`space-y-2.5 rounded-xl border p-3 ${batch ? "border-accent/60 bg-[#161310]" : "border-border bg-card"}`}>
            <label className="flex items-center gap-2.5 text-sm">
              <input type="checkbox" checked={!!batch} onChange={(e) => { setBatch(e.target.checked ? { name: "", servings: "", ate: 1 } : null); if (e.target.checked) setSaveAs(null); }} className="size-5 accent-[var(--accent)]" />
              <span><b>Big batch?</b> Soup, chili, a casserole… Add everything that went in the pot, and log just your bowl.</span>
            </label>
            {batch && (
              <div className="space-y-2.5">
                <input value={batch.name} onChange={(e) => setBatch({ ...batch, name: e.target.value })} placeholder="Name it, e.g. Chicken tortilla soup" aria-label="Name of the dish"
                  className={`min-h-11 w-full rounded-lg border bg-bg px-3 text-base outline-none focus:border-accent ${batch.name.trim() ? "border-[#2a2a2a]" : "border-accent"}`} />
                <label className="flex items-center gap-2 text-[14px]">The whole pot makes
                  <input type="number" inputMode="numeric" min={1} value={batch.servings} onChange={(e) => setBatch({ ...batch, servings: e.target.value })} aria-label="Servings in the whole pot"
                    placeholder="6" className={`min-h-11 w-20 rounded-lg border bg-bg px-2 text-center text-base outline-none focus:border-accent ${Number(batch.servings) >= 1 ? "border-[#2a2a2a]" : "border-accent"}`} />
                  servings
                </label>
                <div className="flex items-center gap-1.5">
                  <span className="text-[13px] text-[#a8a8a8]">I ate</span>
                  {([[0.5, "½"], [1, "1"], [1.5, "1½"], [2, "2"]] as const).map(([k, l]) => (
                    <button key={k} type="button" onClick={() => setBatch({ ...batch, ate: k })} aria-pressed={batch.ate === k}
                      className={`min-h-10 flex-1 rounded-lg border text-[14px] ${batch.ate === k ? "border-accent bg-accent font-semibold text-black" : "border-[#2a2a2a]"}`}>{l}</button>
                  ))}
                  <span className="text-[13px] text-[#a8a8a8]">serving{batch.ate === 1 ? "" : "s"}</span>
                </div>
                <p className="text-[12px] text-dim">Not sure how many servings? Count the bowls or containers you&apos;ll get out of it. Next time, tap <b>★ {batch.name.trim() || "it"} (1 serving)</b> in your favorites.</p>
              </div>
            )}
          </div>
        )}

        {/* November 20: her own comment on the meal, however she logged it (photo, voice or typed). Speak it or type it. */}
        {!favEdit && items.length > 0 && (comment === null ? (
          <button type="button" onClick={() => setComment("")} className="flex items-center gap-2 text-left text-sm text-[#cfcfcf]">
            <span aria-hidden="true">💬</span><span>Add a comment <span className="text-[12px] text-dim">(how it went, where you were, how you felt)</span></span>
          </button>
        ) : (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between"><span className="text-sm font-semibold">💬 Your comment</span>
              {!comment.trim() && <button type="button" onClick={() => setComment(null)} className="text-[12px] text-dim">Cancel</button>}</div>
            <div className="relative">
              <textarea value={comment} onChange={(e) => setComment(e.target.value)} autoFocus rows={2} maxLength={1000}
                placeholder="e.g. Ate this at my mom's · So bloated after · Starving by 3 pm"
                className="w-full rounded-xl border border-[#2a2a2a] bg-bg p-3 pr-12 text-[16px] leading-snug outline-none focus:border-accent" />
              {noteDictation.supported() && (
                <button type="button" onClick={() => noteDictation.toggle(comment)} aria-label={noteDictation.listening ? "Stop" : "Speak your comment"}
                  className={`absolute right-2 top-2 grid size-9 place-items-center rounded-full ${noteDictation.listening ? "bg-[#ef4444] text-white" : "text-[#a8a8a8]"}`}><Mic /></button>
              )}
            </div>
          </div>
        ))}

        {items.length > 0 && !savedId && !favEdit && !batch && (
          <label className="flex items-center gap-2.5 text-sm">
            <input type="checkbox" checked={saveAs !== null} onChange={(e) => setSaveAs(e.target.checked ? "" : null)} className="size-5 accent-[var(--accent)]" />
            ★ Save as a favorite (log it again with one tap)
          </label>
        )}
        {/* November 10: the name is required to save a favorite, so say so and point at the box. */}
        {saveAs !== null && (
          <label className="block space-y-1.5 rounded-xl border border-accent/60 bg-[#161310] p-3">
            <span className="block text-[14px] font-semibold text-accent">★ Name your favorite to save it</span>
            <input value={saveAs} onChange={(e) => setSaveAs(e.target.value)} autoFocus placeholder="e.g. Daily breakfast" aria-label="Favorite meal name"
              className={`min-h-12 w-full rounded-xl border bg-bg px-4 text-[16px] outline-none focus:border-accent ${saveAs.trim() ? "border-[#2a2a2a]" : "border-accent"}`} />
            <span className="block text-[12px] text-[#a8a8a8]">{saveAs.trim() ? `It will show as “${saveAs.trim()}” in your ★ Favorites.` : "Type a name you'll recognize. Your meal saves once it has a name."}</span>
          </label>
        )}
        {error && <p className="text-sm text-[var(--red)]">{error}</p>}
      </div>

      <div className="border-t border-border bg-[#0f0f0f] pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto w-full max-w-md space-y-2.5 px-4 pt-3">
          {batch && Number(batch.servings) >= 1 && <p className="text-[12px] text-dim">Your {servingsText(batch.ate)} of {potServings} (the whole pot is {Math.round(totals(items).calories)} kcal)</p>}
          <div className="flex justify-between text-[13px] text-[#a8a8a8]">
            <span><b className="text-base text-text">{Math.round(t.calories)}</b> kcal</span>
            <span><b className="text-text">{Math.round(t.protein_g)} g</b> protein</span>
            <span><b className="text-text">{Math.round(t.fiber_g)} g</b> fiber</span>
            <span><b className="text-text">{(t.potassium_mg / 1000).toFixed(1)}k</b> mg K</span>
          </div>
          <button type="button" disabled={busy !== "" || !items.length || (saveAs !== null && !saveAs.trim()) || !batchReady} onClick={save}
            className="min-h-[54px] w-full rounded-[14px] bg-accent text-[17px] font-semibold text-black disabled:opacity-40">
            {busy === "saving" ? "Saving…" : batch ? (batchReady ? `Save my ${servingsText(batch.ate)}` : "Name it and add the servings ↑") : favEdit ? `Save favorite: ${favEdit.name}` : saveAs !== null && !saveAs.trim() ? "Name your favorite first ↑" : editId ? "Save changes" : `Save ${slotLabel}${saveAs !== null ? " + favorite" : ""}`}
          </button>
        </div>
      </div>
    </div>
  );
}

function Pencil() {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></svg>;
}

const now = () => new Date();
const dayLabel = (i: number) => (i === 0 ? "Today" : i === 1 ? "Yesterday" : new Date(now().getTime() - i * 86_400_000).toLocaleDateString("en-US", { weekday: "long" }));
const daysAgo = (d: Date) => Math.round((new Date(now().toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000);

/** When she ate it: now by default (or the past day she's looking at); any day in the last week, or the older day she's on. */
function WhenPicker({ when, onChange }: { when: Date | null; onChange: (d: Date | null) => void }) {
  const d = when ?? now();
  const pad = (n: number) => String(n).padStart(2, "0");
  const dayOffset = daysAgo(d);
  const set = (offset: number, time: string) => {
    const [h, m] = time.split(":").map(Number);
    const x = now(); x.setHours(h, m, 0, 0); x.setDate(x.getDate() - offset);
    onChange(x > now() ? null : x);
  };
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return (
    <div className="flex items-center gap-2 rounded-[14px] border border-border bg-card px-3 py-2">
      <span className="text-[13px] text-[#a8a8a8]">Eaten</span>
      <select aria-label="Day" value={dayOffset} onChange={(e) => set(Number(e.target.value), time)}
        className="min-h-10 flex-1 rounded-lg border border-[#2a2a2a] bg-bg px-2 text-[15px] outline-none focus:border-accent">
        {Array.from({ length: 7 }, (_, i) => (
          <option key={i} value={i}>{dayLabel(i)}</option>
        ))}
        {dayOffset > 6 && <option value={dayOffset}>{d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}</option>}
      </select>
      <input type="time" aria-label="Time" value={time} onChange={(e) => e.target.value && set(dayOffset, e.target.value)}
        className="min-h-10 rounded-lg border border-[#2a2a2a] bg-bg px-2 text-[15px] outline-none focus:border-accent" />
      {when && <button type="button" onClick={() => onChange(null)} className="min-h-10 px-1 text-xs text-accent">Now</button>}
    </div>
  );
}

/** "From label": she types the food and its numbers herself (a nutrition label, a recipe, her coach's plan). */
function OwnNumbers({ onAdd }: { onAdd: (it: FoodItem) => void }) {
  const blank = { name: "", amount: "", calories: "", protein_g: "", fiber_g: "", potassium_mg: "" };
  const [f, setF] = useState(blank);
  const cls = "min-h-11 w-full rounded-lg border border-[#2a2a2a] bg-card px-3 text-base text-text outline-none focus:border-accent";
  const ok = f.name.trim() && f.calories !== "";
  return (
    <div className="space-y-2 rounded-2xl border border-border bg-bg p-3">
      <div className="flex gap-2">
        <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Food, e.g. Protein bar" aria-label="Food" className={cls} />
        <input value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder="1 bar" aria-label="Amount" className={`${cls} w-28`} />
      </div>
      <div className="grid grid-cols-4 gap-2">
        {([["calories", "kcal"], ["protein_g", "protein g"], ["fiber_g", "fiber g"], ["potassium_mg", "K mg"]] as const).map(([k, l]) => (
          <label key={k} className="text-[11px] text-dim">{l}
            <input type="number" inputMode="decimal" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} className={`${cls} mt-1 px-2 text-sm`} />
          </label>
        ))}
      </div>
      <button type="button" disabled={!ok} onClick={() => {
        onAdd({ name: f.name.trim(), amount: f.amount.trim() || "1 serving", calories: Number(f.calories) || 0, protein_g: Number(f.protein_g) || 0, fiber_g: Number(f.fiber_g) || 0, potassium_mg: Number(f.potassium_mg) || 0 });
        setF(blank);
      }} className="min-h-11 w-full rounded-lg border border-accent text-sm font-semibold text-accent disabled:opacity-40">Add to meal</button>
      <p className="text-[11px] text-dim">Leave fiber or potassium blank if the label doesn&apos;t say.</p>
    </div>
  );
}

/** November 7: one favorite in "Edit": rename it, change its foods, or remove it (two taps, so it isn't lost by accident). */
function FavoriteRow({ g, onFoods }: { g: GoTo; onFoods: () => void }) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(g.name);
  const [sure, setSure] = useState(false);
  const [pending, start] = useTransition();
  const [err, setErr] = useState("");
  if (renaming) return (
    <li className="flex items-center gap-1.5 px-3 py-2">
      <input value={name} onChange={(e) => setName(e.target.value)} autoFocus aria-label="New name"
        className="min-h-10 min-w-0 flex-1 rounded-lg border border-[#2a2a2a] bg-bg px-2.5 text-[15px] outline-none focus:border-accent" />
      <button type="button" disabled={pending || !name.trim()} onClick={() => start(async () => { const r = await updateGoTo(g.id, { name }); if (r?.error) setErr(r.error); else setRenaming(false); })}
        className="min-h-10 rounded-lg bg-accent px-3 text-xs font-semibold text-black disabled:opacity-40">{pending ? "…" : "Save"}</button>
      <button type="button" onClick={() => { setRenaming(false); setName(g.name); }} className="min-h-10 px-1 text-xs text-dim">Cancel</button>
      {err && <span className="text-xs text-[var(--red)]">{err}</span>}
    </li>
  );
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
      <span className="min-w-0 flex-1 truncate">{g.name}</span>
      <button type="button" onClick={() => setRenaming(true)} className="min-h-9 text-xs font-semibold text-accent">Rename</button>
      <button type="button" onClick={onFoods} className="min-h-9 text-xs font-semibold text-accent">Change foods</button>
      {sure
        ? <button type="button" disabled={pending} onClick={() => start(async () => { await deleteGoTo(g.id); })} className="min-h-9 text-xs font-semibold text-[var(--red)]">{pending ? "…" : "Yes, delete"}</button>
        : <button type="button" onClick={() => setSure(true)} className="min-h-9 text-xs text-[var(--red)]">Delete</button>}
    </li>
  );
}
