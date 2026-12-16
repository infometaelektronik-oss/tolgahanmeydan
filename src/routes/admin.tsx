import { createFileRoute } from "@tanstack/react-router";
import { AdminPanelPage } from "./tgdizifilm-admin-paneli";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [
      { title: "Yönetim Studio · TG NexoRA TV" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: AdminPanelPage,
});
