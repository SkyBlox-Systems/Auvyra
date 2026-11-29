"use client";

import {
  Badge,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Logo,
  SheetContent,
} from "@auvyra/ui";
import { Check, ChevronDown, ChevronsUpDown, Heart, KeyRound, LogOut, Menu, Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import { selectStation, signOut } from "@/app/dashboard/actions";
import type { UserRole } from "@auvyra/database";
import { findNavSection, navForRole, type DashboardNavGroup } from "@/lib/dashboard-nav";
import { NotificationBell } from "./notification-bell";

interface ShellProps {
  user: { name: string; email: string; role: UserRole };
  station: { id: string; name: string };
  stations: { id: string; name: string }[];
  /** The Support Auvyra link, unless the owner has hidden it. */
  support: string | null;
  children: ReactNode;
}

function NavGroup({ group, pathname, onNavigate }: { group: DashboardNavGroup; pathname: string; onNavigate?: () => void }) {
  const [open, setOpen] = useState(true);
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center justify-between rounded-sm px-2 py-1 text-xs font-medium text-muted hover:text-foreground"
      >
        {group.title}
        <ChevronDown className={cn("size-3.5 transition-transform", !open && "-rotate-90")} aria-hidden="true" />
      </button>
      <div className={cn("grid transition-[grid-template-rows] duration-300", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
        <ul className="mt-0.5 grid gap-0.5 overflow-hidden" inert={!open}>
          {group.items.map((item) => {
            const active = findNavSection(pathname)?.href === item.href;
            const Icon = item.icon;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm transition-colors",
                    active ? "bg-primary/15 text-foreground" : "text-muted hover:bg-elevated hover:text-foreground",
                  )}
                >
                  <Icon className={cn("size-4 shrink-0", active && "text-secondary")} aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{item.title}</span>
                  {item.status === "planned" && (
                    <span className="size-1.5 rounded-full border border-muted/60" title="Planned" />
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

function SidebarContent({ role, pathname, support, onNavigate }: { role: UserRole; pathname: string; support: string | null; onNavigate?: () => void }) {
  return (
    <>
      <div className="flex h-16 items-center px-5">
        <Link href="/dashboard" onClick={onNavigate} className="rounded-md">
          <Logo />
        </Link>
      </div>
      <nav aria-label="Dashboard" className="grid gap-4 px-3 pb-6">
        {navForRole(role).map((group) => (
          <NavGroup key={group.title} group={group} pathname={pathname} onNavigate={onNavigate} />
        ))}
      </nav>
      {support && (
        <div className="px-3 pb-6">
          <a
            href={support}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2.5 rounded-md border border-border px-2 py-2 text-sm text-muted transition-colors hover:bg-elevated hover:text-foreground"
          >
            <Heart className="size-4 shrink-0 text-secondary" aria-hidden="true" />
            <span className="min-w-0 flex-1">Support Auvyra on Ko-fi</span>
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </div>
      )}
    </>
  );
}

function StationSelector({ station, stations }: Pick<ShellProps, "station" | "stations">) {
  const [pending, startTransition] = useTransition();
  if (stations.length < 2) {
    return <span className="hidden max-w-40 truncate text-sm text-muted sm:block">{station.name}</span>;
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" disabled={pending} className="max-w-48">
          <span className="truncate">{station.name}</span>
          <ChevronsUpDown aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>Stations</DropdownMenuLabel>
        {stations.map((option) => (
          <DropdownMenuItem key={option.id} onSelect={() => startTransition(() => selectStation(option.id))}>
            <span className="flex-1 truncate">{option.name}</span>
            {option.id === station.id && <Check aria-hidden="true" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SearchDialog({ role }: { role: UserRole }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const router = useRouter();

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setOpen((value) => !value);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const results = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const items = navForRole(role).flatMap((group) => group.items);
    if (!needle) return items.slice(0, 7);
    return items.filter((item) => item.title.toLowerCase().includes(needle) || item.summary.toLowerCase().includes(needle));
  }, [query, role]);

  function go(href: string) {
    setOpen(false);
    setQuery("");
    router.push(href);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {/* Named by its own text, so what is spoken always starts with what is on screen. The shortcut is announced through aria-keyshortcuts. */}
        <Button variant="ghost" size="sm" aria-keyshortcuts="Control+K">
          <Search aria-hidden="true" />
          <span className="sr-only sm:not-sr-only">Search</span>
          <span className="sr-only"> the dashboard</span>
          <kbd aria-hidden="true" className="hidden rounded-sm border border-border-strong px-1 font-mono text-[10px] md:inline">
            Ctrl K
          </kbd>
        </Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined}>
        <DialogTitle className="sr-only">Search the dashboard</DialogTitle>
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && results[0]) go(results[0].href);
          }}
          placeholder="Go to…"
          className="w-full border-b border-border bg-transparent px-4 py-3 text-sm outline-none placeholder:text-muted"
        />
        <ul className="max-h-80 overflow-y-auto p-2">
          {results.map((item) => (
            <li key={item.href}>
              <button
                type="button"
                onClick={() => go(item.href)}
                className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left text-sm hover:bg-elevated"
              >
                <item.icon className="size-4 text-muted" aria-hidden="true" />
                <span className="flex-1">{item.title}</span>
                {item.status === "planned" && <Badge variant="planned">Planned</Badge>}
              </button>
            </li>
          ))}
          {results.length === 0 && <li className="px-2 py-3 text-sm text-muted">No matching pages.</li>}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

function UserMenu({ user }: Pick<ShellProps, "user">) {
  const initials = user.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {/* The initials are on screen, so they are part of the name too. */}
        <Button variant="ghost" size="icon" aria-label={`Account menu, ${initials}`}>
          <span className="grid size-8 place-items-center rounded-full bg-primary/20 text-xs font-semibold text-secondary">
            {initials}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>
          <span className="block text-sm font-medium text-foreground">{user.name}</span>
          <span className="block truncate">{user.email}</span>
          <span className="block capitalize">{user.role}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void signOut()}>
          <LogOut aria-hidden="true" /> Sign out
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/dashboard/account">
            <KeyRound aria-hidden="true" /> Change password
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function DashboardShell({ user, station, stations, support, children }: ShellProps) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const title = findNavSection(pathname)?.title ?? "Dashboard";

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15.5rem_1fr]">
      <aside className="sticky top-0 hidden h-dvh overflow-y-auto border-r border-border lg:block">
        <SidebarContent role={user.role} pathname={pathname} support={support} />
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-40 flex h-16 items-center gap-2 border-b border-border bg-background/90 px-4 backdrop-blur sm:px-6">
          <Dialog open={drawerOpen} onOpenChange={setDrawerOpen}>
            <DialogTrigger asChild>
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation">
                <Menu aria-hidden="true" />
              </Button>
            </DialogTrigger>
            <SheetContent aria-describedby={undefined}>
              <DialogTitle className="sr-only">Navigation</DialogTitle>
              <DialogDescription className="sr-only">Dashboard sections</DialogDescription>
              <SidebarContent role={user.role} pathname={pathname} support={support} onNavigate={() => setDrawerOpen(false)} />
            </SheetContent>
          </Dialog>
          <p className="min-w-0 truncate text-sm font-medium">{title}</p>
          <span className="hidden text-border-strong sm:block" aria-hidden="true">
            /
          </span>
          <StationSelector station={station} stations={stations} />
          <div className="ml-auto flex items-center gap-1">
            <SearchDialog role={user.role} />
            <NotificationBell />
            <UserMenu user={user} />
          </div>
        </header>
        <main className="p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
