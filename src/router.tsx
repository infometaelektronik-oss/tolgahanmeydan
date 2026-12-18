import { QueryClient } from "@tanstack/react-query";
import { createHashHistory, createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const queryClient = new QueryClient();
  const useHashHistory =
    typeof window !== "undefined" &&
    (window.location.protocol === "file:" ||
      window.location.protocol === "app:" ||
      Boolean((window as unknown as { tgDesktop?: unknown }).tgDesktop));

  const router = createRouter({
    routeTree,
    context: { queryClient },
    history: useHashHistory ? createHashHistory() : undefined,
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
    trailingSlash: "never",
  });

  return router;
};
