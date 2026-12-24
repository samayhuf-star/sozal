import "server-only";

import type { TaskStatus } from "@/lib/assistant/types";
import { prisma } from "@/lib/db";

export async function setTask(userId: string, id: string, data: { status?: TaskStatus; result?: string; title?: string; batchId?: string }) {
  const { count } = await prisma.assistantTask.updateMany({
    where: { id, userId },
    data: { ...data, ...(data.status ? { completedAt: data.status === "DONE" ? new Date() : null } : {}) },
  });
  return count > 0;
}

/** The user's tasks, open ones first. Tasks that started a Shorts run follow that run's real status. */
export async function listTasks(userId: string, take = 200) {
  const running = await prisma.assistantTask.findMany({ where: { userId, status: "IN_PROGRESS", batchId: { not: null } } });
  if (running.length) {
    const batches = new Map((await prisma.autopilotBatch.findMany({ where: { id: { in: running.map((task) => task.batchId!) } } })).map((batch) => [batch.id, batch]));
    for (const task of running) {
      const batch = batches.get(task.batchId!);
      if (!batch) await setTask(userId, task.id, { status: "CANCELED", result: "The batch was removed." });
      else if (batch.status === "FAILED") await setTask(userId, task.id, { status: "FAILED", result: batch.error ?? "The batch failed." });
      else if (batch.status === "READY" || batch.status === "SCHEDULED") {
        await setTask(userId, task.id, { status: batch.done ? "DONE" : "FAILED", result: `${batch.done} of ${batch.total} made and saved as ${batch.status === "READY" ? "drafts" : "scheduled posts"}.${batch.error ? ` ${batch.error}` : ""}` });
      } else await setTask(userId, task.id, { result: `${batch.done} of ${batch.total} made so far.` });
    }
  }
  const rows = await prisma.assistantTask.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take });
  const rank = (status: string) => (status === "DONE" || status === "CANCELED" ? 1 : 0);
  return rows.sort((a, b) => rank(a.status) - rank(b.status) || b.createdAt.getTime() - a.createdAt.getTime());
}
