import { addTask, changeTaskStatus } from "@/actions/assistant-tasks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { listTasks } from "@/lib/assistant/tasks";
import { requireUser } from "@/lib/auth";
import { formatInZone } from "@/lib/time";

export const metadata = { title: "Tasks" };

export const dynamic = "force-dynamic";

const LABELS: Record<string, string> = { PENDING: "Pending", IN_PROGRESS: "In progress", FAILED: "Failed", DONE: "Done", CANCELED: "Canceled" };

export default async function TasksPage() {
  const user = await requireUser();
  const tasks = await listTasks(user.id);
  const open = tasks.filter((task) => !["DONE", "CANCELED"].includes(task.status));
  const closed = tasks.filter((task) => ["DONE", "CANCELED"].includes(task.status));

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-[28px] font-semibold tracking-[-0.02em]">Tasks</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Everything you ask the assistant to do is added here and updated as it gets done.</p>
      </div>
      <form action={addTask} className="flex gap-2">
        <Input name="title" required maxLength={200} placeholder="Add a task yourself" aria-label="New task" />
        <Button type="submit">Add</Button>
      </form>
      {[{ name: "Open", items: open, empty: "Nothing pending." }, { name: "Finished", items: closed, empty: "Nothing finished yet." }].map((group) => (
        <section key={group.name} className="space-y-3">
          <h2 className="text-lg font-semibold tracking-[-0.02em]">{group.name} ({group.items.length})</h2>
          {group.items.length === 0 ? <p className="text-sm text-muted-foreground">{group.empty}</p> : null}
          <ul className="space-y-2">
            {group.items.map((task) => (
              <li key={task.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border bg-card p-4 shadow-card">
                <div className="min-w-0 flex-1 basis-64">
                  <p className="text-sm font-medium break-words">{task.title}</p>
                  {task.result ? <p className="mt-1 text-sm break-words text-muted-foreground">{task.result}</p> : null}
                  <p className="mt-1 text-xs text-muted-foreground">{LABELS[task.status] ?? task.status} · added {formatInZone(task.createdAt, "Asia/Kolkata")}</p>
                </div>
                <div className="flex gap-2">
                  {(["DONE", "CANCELED"].includes(task.status) ? (["PENDING"] as const) : (["DONE", "CANCELED"] as const)).map((status) => (
                    <form key={status} action={changeTaskStatus}>
                      <input type="hidden" name="id" value={task.id} />
                      <input type="hidden" name="status" value={status} />
                      <Button type="submit" size="sm" variant="outline">{status === "DONE" ? "Mark done" : status === "CANCELED" ? "Cancel" : "Reopen"}</Button>
                    </form>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
