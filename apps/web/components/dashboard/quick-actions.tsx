import { Button, Card, CardContent, CardHeader, CardTitle } from "@auvyra/ui";
import Link from "next/link";
import { CalendarPlus, FilePlus2, Headphones, type LucideIcon, Megaphone, Paintbrush, UserPlus } from "lucide-react";
import type { UserRole } from "@auvyra/database";
import { can, type Permission } from "@/lib/auth/permissions";

const actions: { label: string; icon: LucideIcon; href: string; permission: Permission }[] = [
  { label: "Open the Studio", icon: Headphones, href: "/dashboard/studio", permission: "community.moderate" },
  { label: "Create article", icon: FilePlus2, href: "/dashboard/articles/new", permission: "content.write" },
  { label: "Create news post", icon: Megaphone, href: "/dashboard/news/new", permission: "content.write" },
  { label: "Add presenter", icon: UserPlus, href: "/dashboard/presenters/new", permission: "presenters.manage" },
  { label: "Add show", icon: CalendarPlus, href: "/dashboard/schedule/new", permission: "schedule.manage" },
  { label: "Customize website", icon: Paintbrush, href: "/builder", permission: "appearance.manage" },
];

export const hasQuickActions = (role: UserRole) => actions.some((action) => can(role, action.permission));

export function QuickActions({ role }: { role: UserRole }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Quick actions</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-1">
        {actions.filter((action) => can(role, action.permission)).map(({ label, icon: Icon, href }) => (
          <Button key={label} asChild variant="ghost" className="justify-start text-foreground">
            <Link href={href}>
              <Icon aria-hidden="true" className="text-secondary" />
              {label}
            </Link>
          </Button>
        ))}
      </CardContent>
    </Card>
  );
}
