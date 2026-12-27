"use client";

import { Compass, Luggage, Map as MapIcon, Moon, PanelLeftClose, PanelLeftOpen, Settings, Sparkles, Sun } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { AssistantPanel } from "@/components/ai/assistant-panel";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useAuth } from "@/stores/auth";
import { useExploreStore } from "@/stores/explore";
import { useThemeStore } from "@/stores/theme";

const NAV = [
  { href: "/explore", label: "Explore", icon: MapIcon },
  { href: "/destinations", label: "Destinations", icon: Compass },
  { href: "/trips", label: "My Trips", icon: Luggage },
  { href: "/settings", label: "Settings", icon: Settings },
];

/** `usePathname` is runtime data; isolating it keeps routes prerenderable. */
function WithPathname({ children }: { children: (pathname: string) => ReactNode }) {
  return children(usePathname());
}

function PathAware({ render }: { render: (pathname: string) => ReactNode }) {
  return (
    <Suspense fallback={render("")}>
      <WithPathname>{render}</WithPathname>
    </Suspense>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { navCollapsed, setNavCollapsed, assistantOpen, setAssistantOpen } = useExploreStore();
  const session = useAuth((s) => s.session);

  return (
    <div className="fixed inset-0 flex h-dvh w-full overflow-hidden overscroll-none bg-paper">
      {/* Desktop navigation */}
      <nav
        aria-label="Primary"
        className={cn(
          "relative z-30 hidden shrink-0 flex-col border-r border-line bg-paper transition-[width] duration-300 ease-out md:flex",
          navCollapsed ? "w-[68px]" : "w-[216px]",
        )}
      >
        <div className={cn("flex h-16 items-center", navCollapsed ? "justify-center" : "justify-between px-5")}>
          <Link href="/" className="group flex items-baseline gap-2" aria-label="ATLAS home">
            <AtlasMark />
            {!navCollapsed && <span className="font-display text-[22px] tracking-[0.06em] text-pine">ATLAS</span>}
          </Link>
        </div>

        <PathAware
          render={(pathname) => (
            <ul className="mt-2 flex flex-col gap-0.5 px-3">
              {NAV.map(({ href, label, icon: Icon }) => {
                const active = pathname === href || pathname.startsWith(`${href}/`);
                const link = (
                  <Link
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex h-10 items-center gap-3 rounded-[10px] text-[13.5px] font-semibold transition-colors",
                      navCollapsed ? "justify-center" : "px-3",
                      active ? "bg-sage-50 text-pine" : "text-muted hover:bg-sage-50/60 hover:text-pine",
                    )}
                  >
                    <Icon className="size-[18px]" strokeWidth={active ? 2.2 : 1.9} />
                    {!navCollapsed && label}
                  </Link>
                );
                return (
                  <li key={href}>
                    {navCollapsed ? (
                      <Tooltip content={label} side="right">
                        {link}
                      </Tooltip>
                    ) : (
                      link
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        />

        <div className="mt-6 px-3">
          <button
            type="button"
            onClick={() => setAssistantOpen(!assistantOpen)}
            aria-pressed={assistantOpen}
            className={cn(
              "flex h-10 w-full items-center gap-3 rounded-[10px] text-[13.5px] font-semibold transition-colors",
              navCollapsed ? "justify-center" : "px-3",
              assistantOpen ? "bg-pine text-paper" : "text-muted hover:bg-sage-50/60 hover:text-pine",
            )}
          >
            <Sparkles className="size-[18px]" />
            {!navCollapsed && "Assistant"}
          </button>
        </div>

        <div className="mt-auto flex flex-col gap-2 p-3">
          {!navCollapsed && (
            <p className="px-3 text-[11px] leading-relaxed text-faint">
              {session ? `Signed in as ${session.user.email}` : "Guest mode · trips saved on this device"}
            </p>
          )}
          <ThemeToggle collapsed={navCollapsed} />
          <button
            type="button"
            onClick={() => setNavCollapsed(!navCollapsed)}
            aria-label={navCollapsed ? "Expand navigation" : "Collapse navigation"}
            className={cn(
              "flex h-9 items-center gap-3 rounded-[10px] text-[12.5px] font-semibold text-faint hover:bg-sage-50/60 hover:text-pine",
              navCollapsed ? "justify-center" : "px-3",
            )}
          >
            {navCollapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
            {!navCollapsed && "Collapse"}
          </button>
        </div>
      </nav>

      <main className="relative h-full min-h-0 min-w-0 flex-1">{children}</main>

      <AssistantPanel />

      {/* Mobile tab bar */}
      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-40 flex border-t border-line-strong bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      >
        <PathAware
          render={(pathname) =>
            NAV.slice(0, 3).map(({ href, label, icon: Icon }) => {
              const active = pathname === href || pathname.startsWith(`${href}/`);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[10.5px] font-semibold",
                    active ? "text-pine" : "text-muted",
                  )}
                >
                  <Icon className="size-5" strokeWidth={active ? 2.2 : 1.8} />
                  {label}
                </Link>
              );
            })
          }
        />
        <button
          type="button"
          onClick={() => setAssistantOpen(!assistantOpen)}
          className={cn(
            "flex h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[10.5px] font-semibold",
            assistantOpen ? "text-pine" : "text-muted",
          )}
        >
          <Sparkles className="size-5" />
          Assistant
        </button>
        <PathAware
          render={(pathname) => (
            <Link
              href="/settings"
              className={cn(
                "flex h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[10.5px] font-semibold",
                pathname.startsWith("/settings") ? "text-pine" : "text-muted",
              )}
            >
              <Settings className="size-5" />
              Settings
            </Link>
          )}
        />
      </nav>
    </div>
  );
}

/** Icon and label switch in CSS so the server render never disagrees with the saved theme. */
function ThemeToggle({ collapsed }: { collapsed: boolean }) {
  const setTheme = useThemeStore((s) => s.setTheme);
  const toggle = () => {
    const next = document.documentElement.classList.contains("dark") ? "light" : "dark";
    const apply = () => {
      document.documentElement.classList.toggle("dark", next === "dark");
      setTheme(next);
    };
    if (document.startViewTransition && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      document.startViewTransition(apply);
    } else {
      apply();
    }
  };
  const button = (
    <button
      type="button"
      onClick={toggle}
      aria-label="Toggle dark mode"
      className={cn(
        "group flex h-9 items-center gap-3 rounded-[10px] text-[12.5px] font-semibold text-faint hover:bg-sage-50/60 hover:text-pine",
        collapsed ? "justify-center" : "px-3",
      )}
    >
      <span className="relative grid size-4 place-items-center">
        <Moon className="size-4 transition-transform duration-300 group-hover:-rotate-12 dark:hidden" />
        <Sun className="hidden size-4 text-sand transition-transform duration-500 group-hover:rotate-45 dark:block" />
      </span>
      {!collapsed && (
        <>
          <span className="dark:hidden">Dark mode</span>
          <span className="hidden dark:inline">Light mode</span>
        </>
      )}
    </button>
  );
  return collapsed ? (
    <Tooltip content="Toggle dark mode" side="right">
      {button}
    </Tooltip>
  ) : (
    button
  );
}

export function AtlasMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" className={cn("size-7 shrink-0", className)} aria-hidden>
      <circle cx="14" cy="14" r="12.5" fill="none" stroke="var(--color-pine)" strokeWidth="1.4" />
      <path
        d="M5 18.5 10.5 11l3.5 4.5 3-3.5 6 6.5"
        fill="none"
        stroke="var(--color-forest)"
        strokeWidth="1.6"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <path d="M3.5 14h21M14 1.5c-3.5 3.6-3.5 21.4 0 25M14 1.5c3.5 3.6 3.5 21.4 0 25" fill="none" stroke="var(--color-sage)" strokeWidth=".8" />
    </svg>
  );
}
