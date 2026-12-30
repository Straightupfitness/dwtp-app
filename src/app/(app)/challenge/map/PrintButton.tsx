"use client";
export default function PrintButton() {
  return <button type="button" onClick={() => window.print()} className="min-h-11 rounded-xl bg-accent px-4 font-semibold text-black">Print</button>;
}
