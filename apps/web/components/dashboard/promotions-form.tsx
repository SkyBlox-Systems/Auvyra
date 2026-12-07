"use client";

import { Button, Card, CardContent, CardHeader, CardTitle, Input, Select, Textarea } from "@auvyra/ui";
import { ChevronDown, ChevronUp, ExternalLink, Plus, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { savePromotionsAction } from "@/app/dashboard/promotions-actions";
import { ImageField } from "@/components/builder/media-picker";
import type { FormResult } from "@/lib/forms";
import { MOST_GALLERY, MOST_GENRES, MOST_POST_PICTURES, MOST_POSTS, MOST_SOCIALS, POST_KINDS, SOCIAL_NETWORKS, type PostKind, type SocialNetwork } from "@/lib/services/promotions-options";
import type { PromotionListing, PromotionPost } from "@/lib/services/promotions";
import { Field } from "./ui";

/** An ISO time as a datetime-local input wants it, in the browser's own time. */
function forInput(iso: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

const fromInput = (value: string) => (value ? new Date(value).toISOString() : "");

function blankPost(): PromotionPost {
  const starts = new Date();
  starts.setMinutes(0, 0, 0);
  const ends = new Date(starts.getTime() + 7 * 24 * 60 * 60 * 1000);
  return { id: "", kind: "event", title: "", text: "", imageUrl: "", gallery: [], link: "", buttonLabel: "", happensAt: "", location: "", code: "", startsAt: starts.toISOString(), endsAt: ends.toISOString() };
}

const splitGenres = (value: string) =>
  value
    .split(",")
    .map((genre) => genre.trim())
    .filter(Boolean);

/** A row of pictures from the Media Library, with a way to add and remove them. */
function Pictures({ label, values, most, onChange, errorAt }: { label: string; values: string[]; most: number; onChange: (values: string[]) => void; errorAt: (index: number) => string | undefined }) {
  return (
    <div className="grid gap-3">
      <p className="text-sm font-medium">{label}</p>
      {values.length === 0 && <p className="text-xs text-muted">None yet.</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        {values.map((value, index) => (
          <div key={index} className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <ImageField label={`${label}: picture ${index + 1}`} value={value} error={errorAt(index)} onChange={(url) => onChange(values.map((current, at) => (at === index ? url : current)))} />
            </div>
            <Button type="button" variant="ghost" size="icon" className="mt-7 size-8" aria-label={`Remove ${label.toLowerCase()} picture ${index + 1}`} onClick={() => onChange(values.filter((_, at) => at !== index))}>
              <Trash2 aria-hidden="true" />
            </Button>
          </div>
        ))}
      </div>
      {values.length < most && (
        <Button type="button" variant="secondary" size="sm" className="w-fit" onClick={() => onChange([...values, ""])}>
          <Plus aria-hidden="true" /> Add a picture
        </Button>
      )}
    </div>
  );
}

/** The station's listing and its posts for auvyra.org. Saving sends them straight away. */
export function PromotionsForm({ initial, siteUrl, pageUrl }: { initial: { listing: PromotionListing; posts: PromotionPost[] }; siteUrl: string; pageUrl: string }) {
  const [listing, setListing] = useState(initial.listing);
  const [genres, setGenres] = useState(initial.listing.genres.join(", "));
  const [posts, setPosts] = useState(initial.posts);
  const [open, setOpen] = useState<number | null>(initial.posts.length === 0 ? null : 0);
  const [result, setResult] = useState<FormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const errors = result && !result.ok ? (result.fields ?? {}) : {};
  const set = (change: Partial<PromotionListing>) => setListing((current) => ({ ...current, ...change }));
  const setPost = (index: number, change: Partial<PromotionPost>) => setPosts((current) => current.map((post, at) => (at === index ? { ...post, ...change } : post)));
  const postHasError = (index: number) => Object.keys(errors).some((key) => key.startsWith(`posts.${index}.`));

  return (
    <form
      className="grid max-w-3xl gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const answer = await savePromotionsAction({ listing: { ...listing, genres: splitGenres(genres) }, posts });
          setResult(answer);
          // Open the first post with a problem, so it can be seen.
          const wrong = posts.findIndex((_, index) => Object.keys(answer.ok ? {} : (answer.fields ?? {})).some((key) => key.startsWith(`posts.${index}.`)));
          if (wrong >= 0) setOpen(wrong);
        });
      }}
    >
      <Card>
        <CardHeader>
          <CardTitle>Your station on auvyra.org</CardTitle>
          <p className="text-sm text-muted">Your station gets its own page on auvyra.org. Its name, logo and tagline come from your website.</p>
        </CardHeader>
        <CardContent className="grid gap-4">
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={listing.enabled} onChange={(event) => set({ enabled: event.target.checked })} />
            <span>
              List this station
              <span className="block text-xs text-muted">Off: only your events and offers are shown, without a page for the station.</span>
            </span>
          </label>
          <Field label="Summary" hint="One or two lines for your station's card. Up to 160 characters." error={errors["listing.summary"]}>
            <Input maxLength={160} value={listing.summary} onChange={(event) => set({ summary: event.target.value })} />
          </Field>
          <Field label="About the station" hint="For your station's page: who you are, what you play, when to tune in. Up to 3,000 characters; leave a blank line for a new paragraph." error={errors["listing.description"]}>
            <Textarea rows={8} maxLength={3000} value={listing.description} onChange={(event) => set({ description: event.target.value })} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Genres" hint={`Up to ${MOST_GENRES}, with commas between.`} error={errors["listing.genres"]} className="sm:col-span-3">
              <Input value={genres} placeholder="Chill, Indie, Talk" onChange={(event) => setGenres(event.target.value)} />
            </Field>
            <Field label="Where you are" hint="Such as Bristol, UK." error={errors["listing.location"]}>
              <Input maxLength={80} value={listing.location} onChange={(event) => set({ location: event.target.value })} />
            </Field>
            <Field label="Language" hint="Such as English." error={errors["listing.language"]}>
              <Input maxLength={40} value={listing.language} onChange={(event) => set({ language: event.target.value })} />
            </Field>
            <Field label="Listen link" hint="Empty: your home page." error={errors["listing.listenUrl"]}>
              <Input value={listing.listenUrl} placeholder="/listen" onChange={(event) => set({ listenUrl: event.target.value })} />
            </Field>
          </div>
          <ImageField label="Banner" hint="A wide picture across the top of your station's page and card. 1600 × 600 or so looks best." value={listing.bannerUrl} error={errors["listing.bannerUrl"]} onChange={(url) => set({ bannerUrl: url })} />
          <Pictures label="Gallery" values={listing.gallery} most={MOST_GALLERY} onChange={(gallery) => set({ gallery })} errorAt={(index) => errors[`listing.gallery.${index}`]} />

          <div className="grid gap-3">
            <p className="text-sm font-medium">Social links</p>
            {listing.socials.length === 0 && <p className="text-xs text-muted">None yet.</p>}
            {listing.socials.map((social, index) => (
              <div key={index} className="grid gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    aria-label={`Social network ${index + 1}`}
                    className="w-40"
                    value={social.network}
                    onChange={(event) => set({ socials: listing.socials.map((current, at) => (at === index ? { ...current, network: event.target.value as SocialNetwork } : current)) })}
                  >
                    {Object.entries(SOCIAL_NETWORKS).map(([key, network]) => (
                      <option key={key} value={key}>
                        {network.label}
                      </option>
                    ))}
                  </Select>
                  <Input
                    aria-label={`Social link ${index + 1}`}
                    className="min-w-0 flex-1"
                    placeholder={`https://${SOCIAL_NETWORKS[social.network].hosts[0]}/…`}
                    value={social.url}
                    onChange={(event) => set({ socials: listing.socials.map((current, at) => (at === index ? { ...current, url: event.target.value } : current)) })}
                  />
                  <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Remove social link ${index + 1}`} onClick={() => set({ socials: listing.socials.filter((_, at) => at !== index) })}>
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>
                {errors[`listing.socials.${index}`] && <p className="text-sm text-danger">{errors[`listing.socials.${index}`]}</p>}
              </div>
            ))}
            {listing.socials.length < MOST_SOCIALS && (
              <Button type="button" variant="secondary" size="sm" className="w-fit" onClick={() => set({ socials: [...listing.socials, { network: "instagram", url: "" }] })}>
                <Plus aria-hidden="true" /> Add a social link
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="mt-2">
        <h2 className="text-lg font-semibold">Events, offers and news</h2>
        <p className="text-sm text-muted">Up to {MOST_POSTS} at a time, each shown on auvyra.org for up to 30 days. Pictures and links have to be on {siteUrl}.</p>
      </div>

      {posts.map((post, index) => {
        const expanded = open === index || postHasError(index);
        return (
          <Card key={post.id || `new-${index}`}>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : index)}>
                {expanded ? <ChevronUp aria-hidden="true" className="size-4 shrink-0" /> : <ChevronDown aria-hidden="true" className="size-4 shrink-0" />}
                <span className="truncate font-semibold">{post.title || `New ${POST_KINDS[post.kind].toLowerCase()}`}</span>
                <span className="shrink-0 rounded-full bg-elevated px-2 py-0.5 text-xs text-muted">{POST_KINDS[post.kind]}</span>
              </button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setPosts((current) => current.filter((_, at) => at !== index))}>
                Remove
              </Button>
            </CardHeader>
            {expanded && (
              <CardContent className="grid gap-4">
                <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
                  <Field label="Kind">
                    <Select value={post.kind} onChange={(event) => setPost(index, { kind: event.target.value as PostKind })}>
                      {Object.entries(POST_KINDS).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Title" error={errors[`posts.${index}.title`]}>
                    <Input maxLength={80} value={post.title} onChange={(event) => setPost(index, { title: event.target.value })} />
                  </Field>
                </div>
                <Field label="Description" hint="Up to 2,000 characters; leave a blank line for a new paragraph." error={errors[`posts.${index}.text`]}>
                  <Textarea rows={6} maxLength={2000} value={post.text} onChange={(event) => setPost(index, { text: event.target.value })} />
                </Field>
                {post.kind === "event" && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="When it happens" hint="Optional." error={errors[`posts.${index}.happensAt`]}>
                      <Input type="datetime-local" value={forInput(post.happensAt)} onChange={(event) => setPost(index, { happensAt: fromInput(event.target.value) })} />
                    </Field>
                    <Field label="Where" hint="Optional. Such as On air, or a venue." error={errors[`posts.${index}.location`]}>
                      <Input maxLength={80} value={post.location} onChange={(event) => setPost(index, { location: event.target.value })} />
                    </Field>
                  </div>
                )}
                {post.kind === "offer" && (
                  <Field label="Code" hint="Optional. A code listeners use, shown beside the offer." error={errors[`posts.${index}.code`]}>
                    <Input maxLength={40} value={post.code} onChange={(event) => setPost(index, { code: event.target.value })} />
                  </Field>
                )}
                <ImageField label="Main picture" hint="Optional. Shown on the card, 16:9 looks best." value={post.imageUrl} error={errors[`posts.${index}.imageUrl`]} onChange={(url) => setPost(index, { imageUrl: url })} />
                <Pictures label="More pictures" values={post.gallery} most={MOST_POST_PICTURES} onChange={(gallery) => setPost(index, { gallery })} errorAt={(at) => errors[`posts.${index}.gallery.${at}`]} />
                <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
                  <Field label="Link" hint="Optional. A page on your own website, such as /events/summer-party. Empty: your home page." error={errors[`posts.${index}.link`]}>
                    <Input value={post.link} onChange={(event) => setPost(index, { link: event.target.value })} />
                  </Field>
                  <Field label="Button" hint="Empty: Find out more." error={errors[`posts.${index}.buttonLabel`]}>
                    <Input maxLength={30} value={post.buttonLabel} placeholder="Get tickets" onChange={(event) => setPost(index, { buttonLabel: event.target.value })} />
                  </Field>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Show from" error={errors[`posts.${index}.startsAt`]}>
                    <Input type="datetime-local" value={forInput(post.startsAt)} onChange={(event) => setPost(index, { startsAt: fromInput(event.target.value) })} />
                  </Field>
                  <Field label="Show until" hint="30 days at most." error={errors[`posts.${index}.endsAt`]}>
                    <Input type="datetime-local" value={forInput(post.endsAt)} onChange={(event) => setPost(index, { endsAt: fromInput(event.target.value) })} />
                  </Field>
                </div>
              </CardContent>
            )}
          </Card>
        );
      })}

      <div className="flex flex-wrap items-center gap-3">
        {posts.length < MOST_POSTS && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setPosts((current) => [...current, blankPost()]);
              setOpen(posts.length);
            }}
          >
            <Plus aria-hidden="true" /> Add an event, offer or news
          </Button>
        )}
        <Button type="submit" disabled={pending}>
          {pending ? "Sending…" : "Save and send to auvyra.org"}
        </Button>
        {pageUrl && (listing.enabled || posts.length > 0) && (
          <a href={pageUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm text-secondary underline underline-offset-2">
            See it on auvyra.org <ExternalLink aria-hidden="true" className="size-3.5" />
          </a>
        )}
      </div>
      {result && (
        <p role={result.ok ? "status" : "alert"} className={result.ok ? "text-sm text-success" : "text-sm text-danger"}>
          {result.message}
        </p>
      )}
    </form>
  );
}
