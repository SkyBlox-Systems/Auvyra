/** Slugs a custom page cannot take, because a built-in route already answers there. */
export const RESERVED_PAGE_SLUGS = new Set([
  "account", "api", "apply", "articles", "builder", "charts", "competitions", "contact", "dashboard", "desk", "embed", "events", "feed", "listen", "listen-again", "login", "manifest", "media", "news", "newsletter",
  "podcasts", "polls", "presenters", "recently-played", "requests", "robots", "schedule", "search", "setup", "shoutouts", "shows", "site-preview", "sitemap",
]);
