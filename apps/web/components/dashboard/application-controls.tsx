"use client";

import { Button, Card, CardContent, Input, Select, Textarea } from "@auvyra/ui";
import { Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { addApplicationNoteAction, deleteApplicationAction, saveApplicationsConfigAction, setApplicationStatusAction } from "@/app/dashboard/admin-actions";
import type { FormResult } from "@/lib/forms";
import { DeleteButton } from "./form-parts";
import { Field } from "./ui";

export function ReviewControls({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <div className="grid gap-3">
      <Field label="Status">
        <Select
          value={status}
          disabled={pending}
          className="sm:max-w-56"
          onChange={(event) =>
            startTransition(async () => {
              const result = await setApplicationStatusAction(id, event.target.value);
              if (result.ok) router.refresh();
              else setError(result.message ?? "That did not work.");
            })
          }
        >
          <option value="new">New</option>
          <option value="reviewing">Reviewing</option>
          <option value="accepted">Accepted</option>
          <option value="rejected">Rejected</option>
        </Select>
      </Field>
      <form
        className="grid gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          startTransition(async () => {
            const result = await addApplicationNoteAction(id, note);
            if (result.ok) {
              setNote("");
              router.refresh();
            } else setError(result.message ?? "That did not work.");
          });
        }}
      >
        <Field label="Add an internal note" hint="Only staff can see notes.">
          <Textarea required value={note} onChange={(event) => setNote(event.target.value)} />
        </Field>
        <Button type="submit" variant="secondary" size="sm" disabled={pending} className="w-fit">
          Add note
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <DeleteButton
        label="Delete application"
        onDelete={async () => {
          const result = await deleteApplicationAction(id);
          if (result.ok) router.push("/dashboard/applications");
          return result;
        }}
      />
    </div>
  );
}

interface FormConfig {
  open: string[];
  intro: string;
  questions: { label: string; required: boolean }[];
}

export function ApplicationFormEditor({ initial, positions }: { initial: FormConfig; positions: Record<string, string> }) {
  const [config, setConfig] = useState(initial);
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const updateQuestion = (index: number, patch: Partial<FormConfig["questions"][number]>) =>
    setConfig({ ...config, questions: config.questions.map((question, position) => (position === index ? { ...question, ...patch } : question)) });

  return (
    <form
      className="grid max-w-2xl gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => setResult(await saveApplicationsConfigAction(config)));
      }}
    >
      <Card>
        <CardContent className="grid gap-4">
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium">Open positions</legend>
            <p className="mb-2 text-xs text-muted">With none selected, your Join the team page says applications are closed.</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {Object.entries(positions).map(([value, label]) => (
                <label key={value} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={config.open.includes(value)}
                    onChange={(event) =>
                      setConfig({ ...config, open: event.target.checked ? [...config.open, value] : config.open.filter((item) => item !== value) })
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          <Field label="Introduction">
            <Textarea maxLength={500} value={config.intro} onChange={(event) => setConfig({ ...config, intro: event.target.value })} />
          </Field>
          <div>
            <p className="mb-1.5 text-sm font-medium">Questions</p>
            <div className="grid gap-2">
              {config.questions.map((question, index) => (
                <div key={index} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2">
                  <Input aria-label={`Question ${index + 1}`} maxLength={120} value={question.label} onChange={(event) => updateQuestion(index, { label: event.target.value })} />
                  <label className="flex items-center gap-1.5 text-xs text-muted">
                    <input type="checkbox" className="size-4 accent-primary" checked={question.required} onChange={(event) => updateQuestion(index, { required: event.target.checked })} />
                    Required
                  </label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove question ${index + 1}`}
                    onClick={() => setConfig({ ...config, questions: config.questions.filter((_, position) => position !== index) })}
                  >
                    <X aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mt-1"
              disabled={config.questions.length >= 12}
              onClick={() => setConfig({ ...config, questions: [...config.questions, { label: "", required: false }] })}
            >
              <Plus aria-hidden="true" /> Add question
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save form"}
            </Button>
            {result?.message && (
              <p role="status" className={result.ok ? "text-sm text-success" : "text-sm text-danger"}>
                {result.message}
              </p>
            )}
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
