import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router"
import { StrictMode, useEffect } from "react"
import { preload } from "react-dom"
import { createRoot } from "react-dom/client"
import { Toaster } from "sonner"
import { z } from "zod"
import { suiteIds } from "./compare/suites"
import { formats } from "./documents/output"
import { samples } from "./documents/samples"
import { Landing } from "./landing/Landing"
import { FileProvider } from "./ui/files"
import "./ui/base.css"

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      networkMode: "always",
      retry: false,
      staleTime: Infinity,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
  },
})

function Frame() {
  return (
    <FileProvider>
      <Outlet />
      <Toaster position="bottom-center" closeButton />
    </FileProvider>
  )
}
const root = createRootRoute({
  component: Frame,
  notFoundComponent: () => (
    <main className="page-status">
      <h1>Page not found</h1>
      <a href="#/">Return to DocTiny</a>
    </main>
  ),
})
const home = createRoute({ getParentRoute: () => root, path: "/", component: Landing })
const page = z.number().int().min(1).max(40).optional().catch(undefined)
const options = z.object({
  page,
  sample: z
    .enum(samples.map((s) => s.id))
    .optional()
    .catch(undefined),
  format: z.enum(formats).optional().catch(undefined),
})
export const appRoute = createRoute({
  getParentRoute: () => root,
  path: "/app",
  validateSearch: (search: Record<string, unknown>) => options.parse(search),
  component: lazyRouteComponent(() => import("./workspace/Workspace"), "Workspace"),
})

const evaluation = z.object({
  page,
  sample: z.enum(suiteIds).optional().catch(undefined),
  local: z.boolean().optional().catch(undefined),
})
const compareRoute = createRoute({
  getParentRoute: () => root,
  path: "/compare",
  validateSearch: (search: Record<string, unknown>) => evaluation.parse(search),
  component: lazyRouteComponent(() => import("./compare/Compare"), "Compare"),
})
const router = createRouter({
  routeTree: root.addChildren([home, appRoute, compareRoute]),
  history: createHashHistory(),
  defaultPreload: "intent",
  scrollRestoration: true,
  defaultPendingMs: 180,
  defaultPendingComponent: () => (
    <div className="page-status" role="status">
      Opening DocTiny…
    </div>
  ),
})
if (router.state.location.pathname === "/") {
  preload("./studio/scanner.webp", { as: "image", type: "image/webp", fetchPriority: "high" })
}
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}

function App() {
  useEffect(
    () =>
      router.subscribe("onResolved", ({ toLocation }) => {
        document.title =
          toLocation.pathname === "/app"
            ? "Workspace · DocTiny"
            : toLocation.pathname === "/compare"
              ? "Compare readers · DocTiny"
              : "DocTiny · Local document parser"
      }),
    [],
  )
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
}

const container = document.getElementById("root")
if (container)
  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
