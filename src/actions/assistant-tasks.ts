"use server";

import { revalidatePath } from "next/cache";

import { setTask } from "@/lib/assistant/tasks";
import { TASK_STATUSES, type TaskStatus } from "@/lib/assistant/types";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export async function addTask(formData: FormData) {
  const user = await requireUser();
  const title = String(formData.get("title") ?? "").trim().slice(0, 200);
  if (title) await prisma.assistantTask.create({ data: { userId: user.id, title } });
  revalidatePath("/dashboard/tasks");
}

export async function changeTaskStatus(formData: FormData) {
  const user = await requireUser();
  const status = String(formData.get("status")) as TaskStatus;
  if (TASK_STATUSES.includes(status)) await setTask(user.id, String(formData.get("id")), { status });
  revalidatePath("/dashboard/tasks");
}
