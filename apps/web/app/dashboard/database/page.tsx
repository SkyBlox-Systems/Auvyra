import { DATABASE_ENGINES } from "@auvyra/database";
import { Badge, Card, CardContent } from "@auvyra/ui";
import type { Metadata } from "next";
import { Forbidden } from "@/components/dashboard/states";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";

export const metadata: Metadata = { title: "Database Settings" };

export default async function DatabaseSettingsPage() {
  const { user } = await getDashboardContext();
  if (!can(user.role, "system.manage")) return <Forbidden />;

  const db = await getDb();
  const health = await db.ping();

  return (
    <div className="max-w-2xl">
      <h1 className="text-2xl font-semibold tracking-tight">Database Settings</h1>
      <p className="mt-1 text-sm text-muted">
        Connection details are set through <code className="font-mono text-secondary">DATABASE_URL</code> and are
        never shown here.
      </p>

      <Card className="mt-6">
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <div>
            <p className="text-sm text-muted">Status</p>
            <Badge variant={health.ok ? "success" : "danger"} className="mt-1.5">
              {health.ok ? "Healthy" : "Unreachable"}
            </Badge>
          </div>
          <div>
            <p className="text-sm text-muted">Engine</p>
            <p className="mt-1 font-medium">
              {DATABASE_ENGINES.find((engine) => engine.provider === db.provider)?.label}{" "}
              {health.serverVersion}
            </p>
          </div>
          <div>
            <p className="text-sm text-muted">Latency</p>
            <p className="mt-1 font-medium tabular-nums">{health.latencyMs} ms</p>
          </div>
        </CardContent>
      </Card>

      <h2 className="mt-8 text-sm font-medium">Database engines</h2>
      <ul className="mt-3 divide-y divide-border">
        {DATABASE_ENGINES.map((engine) => (
          <li key={engine.provider} className="flex items-center justify-between py-2.5 text-sm">
            <span>{engine.label}</span>
            <Badge variant={engine.status === "supported" ? "success" : "planned"}>
              {engine.status === "supported" ? "Supported" : "Planned"}
            </Badge>
          </li>
        ))}
      </ul>
    </div>
  );
}
