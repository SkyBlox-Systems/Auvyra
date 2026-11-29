import type { TransactionSql } from "postgres";
import type { Migration } from "../../interfaces/adapter";

const contentColumns = `
  id uuid PRIMARY KEY,
  created_at timestamptz(3) NOT NULL,
  updated_at timestamptz(3) NOT NULL,
  station_id uuid NOT NULL,
  title text NOT NULL,
  slug text NOT NULL,
  body text NOT NULL,
  status text NOT NULL,
  published_at timestamptz(3),
  seo jsonb NOT NULL`;

const publishableColumns = `
  author_id uuid,
  category text,
  featured_image_url text`;

const contentIndexes = (table: string) => `
  CREATE UNIQUE INDEX IF NOT EXISTS ${table}_station_slug_key ON ${table} (station_id, slug);
  CREATE INDEX IF NOT EXISTS ${table}_listing_idx ON ${table} (station_id, status, published_at);`;

/** Must stay in step with schema.ts. The contract suite exercises every column. */
export const postgresMigrations: Migration<TransactionSql>[] = [
  {
    id: "0001-initial-schema",
    async up(sql) {
      await sql.unsafe(`
        CREATE TABLE IF NOT EXISTS users (
          id uuid PRIMARY KEY,
          created_at timestamptz(3) NOT NULL,
          updated_at timestamptz(3) NOT NULL,
          email text NOT NULL CONSTRAINT users_email_key UNIQUE,
          name text NOT NULL,
          password_hash text NOT NULL,
          role text NOT NULL,
          status text NOT NULL,
          last_login_at timestamptz(3)
        );

        CREATE TABLE IF NOT EXISTS sessions (
          id uuid PRIMARY KEY,
          token_hash text NOT NULL CONSTRAINT sessions_token_hash_key UNIQUE,
          user_id uuid NOT NULL,
          user_agent text,
          created_at timestamptz(3) NOT NULL,
          last_seen_at timestamptz(3) NOT NULL,
          expires_at timestamptz(3) NOT NULL
        );
        CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions (user_id);
        CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions (expires_at);

        CREATE TABLE IF NOT EXISTS stations (
          id uuid PRIMARY KEY,
          created_at timestamptz(3) NOT NULL,
          updated_at timestamptz(3) NOT NULL,
          name text NOT NULL,
          slug text NOT NULL CONSTRAINT stations_slug_key UNIQUE,
          description text,
          timezone text NOT NULL,
          branding jsonb NOT NULL,
          social_links jsonb NOT NULL
        );

        CREATE TABLE IF NOT EXISTS news (${contentColumns}, ${publishableColumns});
        ${contentIndexes("news")}

        CREATE TABLE IF NOT EXISTS articles (
          ${contentColumns}, ${publishableColumns},
          excerpt text,
          tags text[] NOT NULL
        );
        ${contentIndexes("articles")}
        CREATE INDEX IF NOT EXISTS articles_tags_idx ON articles USING gin (tags);

        CREATE TABLE IF NOT EXISTS pages (${contentColumns}, show_in_navigation boolean NOT NULL);
        ${contentIndexes("pages")}

        CREATE TABLE IF NOT EXISTS presenters (
          id uuid PRIMARY KEY,
          created_at timestamptz(3) NOT NULL,
          updated_at timestamptz(3) NOT NULL,
          station_id uuid NOT NULL,
          user_id uuid,
          name text NOT NULL,
          slug text NOT NULL,
          photo_url text,
          bio text NOT NULL,
          social_links jsonb NOT NULL,
          status text NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS presenters_station_slug_key ON presenters (station_id, slug);

        CREATE TABLE IF NOT EXISTS shows (
          id uuid PRIMARY KEY,
          created_at timestamptz(3) NOT NULL,
          updated_at timestamptz(3) NOT NULL,
          station_id uuid NOT NULL,
          name text NOT NULL,
          slug text NOT NULL,
          description text NOT NULL,
          artwork_url text,
          presenter_ids text[] NOT NULL,
          timezone text NOT NULL,
          start_date text NOT NULL,
          start_time text NOT NULL,
          duration_minutes integer NOT NULL,
          recurrence jsonb NOT NULL,
          exceptions jsonb NOT NULL,
          is_special_event boolean NOT NULL,
          status text NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS shows_station_slug_key ON shows (station_id, slug);
        CREATE INDEX IF NOT EXISTS shows_status_idx ON shows (station_id, status);

        CREATE TABLE IF NOT EXISTS applications (
          id uuid PRIMARY KEY,
          created_at timestamptz(3) NOT NULL,
          updated_at timestamptz(3) NOT NULL,
          station_id uuid NOT NULL,
          position text NOT NULL,
          applicant_name text NOT NULL,
          applicant_email text NOT NULL,
          answers jsonb NOT NULL,
          status text NOT NULL,
          notes jsonb NOT NULL
        );
        CREATE INDEX IF NOT EXISTS applications_listing_idx ON applications (station_id, status, created_at);

        CREATE TABLE IF NOT EXISTS settings (
          id uuid PRIMARY KEY,
          created_at timestamptz(3) NOT NULL,
          updated_at timestamptz(3) NOT NULL,
          scope text NOT NULL,
          key text NOT NULL,
          value jsonb NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS settings_scope_key_key ON settings (scope, key);

        CREATE TABLE IF NOT EXISTS activity_logs (
          id uuid PRIMARY KEY,
          station_id uuid,
          actor_id uuid,
          action text NOT NULL,
          entity_type text,
          entity_id text,
          summary text NOT NULL,
          created_at timestamptz(3) NOT NULL
        );
        CREATE INDEX IF NOT EXISTS activity_logs_station_idx ON activity_logs (station_id, created_at);

        CREATE TABLE IF NOT EXISTS integrations (
          id uuid PRIMARY KEY,
          created_at timestamptz(3) NOT NULL,
          updated_at timestamptz(3) NOT NULL,
          station_id uuid NOT NULL,
          type text NOT NULL,
          config jsonb NOT NULL,
          secret text,
          status text NOT NULL,
          last_checked_at timestamptz(3)
        );
        CREATE UNIQUE INDEX IF NOT EXISTS integrations_station_type_key ON integrations (station_id, type);
      `);
    },
  },
  {
    id: "0002-contact-submissions",
    async up(sql) {
      await sql.unsafe(`
        CREATE TABLE IF NOT EXISTS contact_submissions (
          id uuid PRIMARY KEY,
          created_at timestamptz(3) NOT NULL,
          updated_at timestamptz(3) NOT NULL,
          station_id uuid NOT NULL,
          name text NOT NULL,
          email text NOT NULL,
          subject text,
          message text NOT NULL,
          status text NOT NULL
        );
        CREATE INDEX IF NOT EXISTS contact_submissions_listing_idx ON contact_submissions (station_id, status, created_at);
      `);
    },
  },
  {
    id: "0005-records-and-song-log",
    async up(sql) {
      await sql.unsafe(`
        CREATE TABLE IF NOT EXISTS track_plays (
          id uuid PRIMARY KEY,
          station_id uuid NOT NULL,
          track_key text NOT NULL,
          title text NOT NULL,
          artist text NOT NULL,
          art text,
          played_at timestamptz NOT NULL,
          is_request boolean NOT NULL DEFAULT false,
          created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE UNIQUE INDEX IF NOT EXISTS track_plays_moment_idx ON track_plays (station_id, played_at);
        CREATE INDEX IF NOT EXISTS track_plays_key_idx ON track_plays (station_id, track_key);

        CREATE TABLE IF NOT EXISTS station_records (
          id uuid PRIMARY KEY,
          station_id uuid NOT NULL,
          kind text NOT NULL,
          parent_id uuid,
          unique_key text,
          value text,
          status text NOT NULL,
          data jsonb NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS station_records_kind_idx ON station_records (station_id, kind, status, created_at);
        CREATE INDEX IF NOT EXISTS station_records_parent_idx ON station_records (station_id, parent_id, value);
        CREATE UNIQUE INDEX IF NOT EXISTS station_records_unique_idx ON station_records (station_id, kind, unique_key) WHERE unique_key IS NOT NULL;
      `);
    },
  },
  {
    id: "0004-track-likes",
    async up(sql) {
      await sql.unsafe(`
        CREATE TABLE IF NOT EXISTS track_likes (
          id uuid PRIMARY KEY,
          station_id uuid NOT NULL,
          track_key text NOT NULL,
          voter text NOT NULL,
          title text NOT NULL,
          artist text NOT NULL,
          art text,
          created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE UNIQUE INDEX IF NOT EXISTS track_likes_voter_idx ON track_likes (station_id, track_key, voter);
        CREATE INDEX IF NOT EXISTS track_likes_track_idx ON track_likes (station_id, track_key);
      `);
    },
  },
  {
    id: "0003-listener-samples-and-media",
    async up(sql) {
      await sql.unsafe(`
        CREATE TABLE IF NOT EXISTS listener_samples (
          id uuid PRIMARY KEY,
          station_id uuid NOT NULL,
          listeners integer NOT NULL,
          created_at timestamptz(3) NOT NULL
        );
        CREATE INDEX IF NOT EXISTS listener_samples_station_idx ON listener_samples (station_id, created_at);
        CREATE INDEX IF NOT EXISTS listener_samples_created_idx ON listener_samples (created_at);

        CREATE TABLE IF NOT EXISTS media_assets (
          id uuid PRIMARY KEY,
          created_at timestamptz(3) NOT NULL,
          updated_at timestamptz(3) NOT NULL,
          station_id uuid NOT NULL,
          uploaded_by uuid,
          file_name text NOT NULL,
          stored_name text NOT NULL,
          mime_type text NOT NULL,
          size_bytes integer NOT NULL
        );
        CREATE INDEX IF NOT EXISTS media_assets_station_idx ON media_assets (station_id, created_at);
      `);
    },
  },
];
