import { redirect } from "next/navigation";

export default function TasksShortcut() {
  redirect("/dashboard/tasks");
}
