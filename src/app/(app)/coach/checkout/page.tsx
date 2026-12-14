import { redirect } from "next/navigation";

/** December 13: Offers moved to Admin (the old Training tab). */
export default async function CheckoutPage({ searchParams }: { searchParams: Promise<{ paid?: string }> }) {
  const { paid } = await searchParams;
  redirect(`/coach/training?offers=1${paid ? `&paid=${encodeURIComponent(paid)}` : ""}`);
}
