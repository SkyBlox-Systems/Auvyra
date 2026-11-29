"use client";

import { Badge, Button, Card, CardContent, Input, Label, Select } from "@auvyra/ui";
import { CircleAlert, CircleCheck, Loader2 } from "lucide-react";
import { useState, useTransition } from "react";
import { disconnect, saveConnection, testConnection, type StationOption, type TestResult } from "./actions";

interface Saved {
  baseUrl: string;
  stationId: number;
  stationName: string;
  streamUrl: string | null;
  hasApiKey: boolean;
}

const CUSTOM_STREAM = "__custom";

const apiKeyLabels = {
  valid: { text: "API key accepted", variant: "success" },
  invalid: { text: "API key rejected", variant: "danger" },
  not_provided: { text: "No API key: public data only", variant: "default" },
} as const;

function streamLabel(stream: StationOption["streams"][number]) {
  const details = [stream.format?.toUpperCase(), stream.bitrate && `${stream.bitrate} kbps`].filter(Boolean).join(" · ");
  return details ? `${stream.label} (${details})` : stream.label;
}

export function AzuraCastForm({ saved }: { saved: Saved | null }) {
  const [baseUrl, setBaseUrl] = useState(saved?.baseUrl ?? "");
  const [apiKey, setApiKey] = useState("");
  const [result, setResult] = useState<TestResult | null>(null);
  const [stationId, setStationId] = useState<number | null>(saved?.stationId ?? null);
  const [streamChoice, setStreamChoice] = useState<string | null>(saved?.streamUrl ?? null);
  const [customStream, setCustomStream] = useState("");
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, startTest] = useTransition();
  const [saving, startSave] = useTransition();

  const stations = result?.ok ? result.stations : [];
  const selected = stations.find((station) => station.id === stationId) ?? stations[0];
  const streams = selected?.streams ?? [];
  const matchedStream = streams.some((stream) => stream.url === streamChoice) ? streamChoice : null;
  const streamValue = streamChoice === CUSTOM_STREAM ? CUSTOM_STREAM : (matchedStream ?? streams[0]?.url ?? CUSTOM_STREAM);

  function runTest() {
    setNotice(null);
    startTest(async () => setResult(await testConnection(baseUrl, apiKey)));
  }

  function save() {
    if (!selected) return;
    const streamUrl = streamValue === CUSTOM_STREAM ? customStream.trim() || null : streamValue;
    startSave(async () => {
      const outcome = await saveConnection({ baseUrl, apiKey, azuracastStationId: selected.id, streamUrl });
      setNotice(outcome);
      if (outcome.ok) setApiKey("");
    });
  }

  function remove() {
    startSave(async () => {
      await disconnect();
      setBaseUrl("");
      setResult(null);
      setNotice({ ok: true, message: "AzuraCast disconnected and the stored key was deleted." });
    });
  }

  return (
    <div className="mt-6 grid gap-4">
      <Card>
        <CardContent className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="baseUrl">AzuraCast URL</Label>
            <Input
              id="baseUrl"
              type="url"
              inputMode="url"
              placeholder="https://radio.example.com"
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="apiKey">API key</Label>
            <Input
              id="apiKey"
              type="password"
              autoComplete="off"
              placeholder={saved?.hasApiKey ? "Saved. Leave blank to keep it." : "Optional for public data"}
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
            />
            <p className="text-xs text-muted">
              Create one in AzuraCast under your account menu, in My API Keys. Changing the server URL requires entering
              it again.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={runTest} disabled={testing || !baseUrl}>
              {testing && <Loader2 className="animate-spin" />}
              {testing ? "Testing…" : "Test connection"}
            </Button>
            {saved && (
              <Button type="button" variant="destructive" onClick={remove} disabled={saving}>
                Disconnect
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {result && !result.ok && (
        <p role="alert" className="flex items-start gap-2 text-sm text-danger">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {result.message}
        </p>
      )}

      {result?.ok && (
        <Card>
          <CardContent className="grid gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="success">
                <CircleCheck className="size-3" aria-hidden="true" /> AzuraCast reachable
              </Badge>
              <Badge variant={apiKeyLabels[result.apiKey].variant}>{apiKeyLabels[result.apiKey].text}</Badge>
            </div>

            {stations.length === 0 ? (
              <p className="text-sm text-muted">
                This server has no public stations. Make a station public in AzuraCast and test again.
              </p>
            ) : (
              <>
                <div className="grid gap-1.5">
                  <Label htmlFor="station">Station</Label>
                  <Select
                    id="station"
                    value={selected?.id}
                    onChange={(event) => {
                      setStationId(Number(event.target.value));
                      setStreamChoice(null);
                    }}
                  >
                    {stations.map((station) => (
                      <option key={station.id} value={station.id}>
                        {station.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="stream">Preferred stream</Label>
                  <Select id="stream" value={streamValue} onChange={(event) => setStreamChoice(event.target.value)}>
                    {streams.map((stream) => (
                      <option key={stream.url} value={stream.url}>
                        {streamLabel(stream)}
                      </option>
                    ))}
                    <option value={CUSTOM_STREAM}>Custom URL…</option>
                  </Select>
                  {streamValue === CUSTOM_STREAM && (
                    <Input
                      type="url"
                      aria-label="Custom stream URL"
                      placeholder="https://stream.example.com/radio.mp3"
                      value={customStream}
                      onChange={(event) => setCustomStream(event.target.value)}
                    />
                  )}
                  <p className="text-xs text-muted">Your public player uses this first, and falls back to the others.</p>
                </div>
                <Button type="button" className="w-fit" onClick={save} disabled={saving}>
                  {saving ? "Saving…" : "Save connection"}
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {!result && saved && (
        <p className="text-sm text-muted">
          Connected to <span className="text-foreground">{saved.stationName}</span>. Test the connection to change it.
        </p>
      )}

      {notice && (
        <p role="status" className={notice.ok ? "text-sm text-success" : "text-sm text-danger"}>
          {notice.message}
        </p>
      )}
    </div>
  );
}
