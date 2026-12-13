"use server";

import { revalidatePath } from "next/cache";
import { markAllRead, markRead } from "@/lib/notifications/store";
import { createClient } from "@/lib/supabase/server";

/** 1 件を既読にする。 */
export async function markReadAction(formData: FormData): Promise<void> {
  const supabase = await createClient();
  await markRead(supabase, formData.get("id"));
  revalidatePath("/notifications");
  revalidatePath("/");
}

/** 未読をすべて既読にする。 */
export async function markAllReadAction(): Promise<void> {
  const supabase = await createClient();
  await markAllRead(supabase);
  revalidatePath("/notifications");
  revalidatePath("/");
}
