import {
  Activity,
  BarChart3,
  BellRing,
  Bot,
  Clock3,
  Database,
  FileText,
  Globe,
  HardDrive,
  Headphones,
  History,
  Images,
  Import,
  Inbox,
  LayoutDashboard,
  LifeBuoy,
  ListMusic,
  type LucideIcon,
  Megaphone,
  Menu,
  MessageCircleHeart,
  MessageSquare,
  Mic2,
  Podcast,
  Music,
  Newspaper,
  Mail,
  Mails,
  Palette,
  Plug,
  Radio,
  RadioTower,
  RefreshCw,
  UserRound,
  Shield,
  Sparkles,
  Star,
  Smartphone,
  Snowflake,
  StickyNote,
  Ticket,
  Trophy,
  UserPlus,
  Users,
  Vote,
} from "lucide-react";
import type { UserRole } from "@auvyra/database";
import { can, type Permission } from "./auth/permissions";

export interface DashboardNavItem {
  title: string;
  href: string;
  icon: LucideIcon;
  /** `planned` sections show a badge in the sidebar. */
  status: "available" | "planned";
  summary: string;
  permission?: Permission;
  /** For a role whose own dashboard already is this page. */
  hiddenFor?: UserRole[];
}

export interface DashboardNavGroup {
  title: string;
  items: DashboardNavItem[];
}

export const dashboardNav: DashboardNavGroup[] = [
  {
    title: "Overview",
    items: [
      { title: "Dashboard", href: "/dashboard", icon: LayoutDashboard, status: "available", summary: "Live station status and recent activity." },
      { title: "Presenter Dashboard", href: "/dashboard/presenter", icon: Mic2, status: "available", summary: "Your next show, your listeners and what is waiting for you.", permission: "onair.view", hiddenFor: ["presenter"] },
      { title: "Station Overview", href: "/dashboard/station", icon: RadioTower, status: "available", summary: "Streams, connection status and programming at a glance.", permission: "station.view" },
      { title: "Analytics", href: "/dashboard/analytics", icon: BarChart3, status: "available", summary: "Listener trends, peak audiences and content performance.", permission: "station.view" },
      { title: "What's New", href: "/dashboard/whats-new", icon: Sparkles, status: "available", summary: "What changed in each version of Auvyra.", permission: "station.view" },
    ],
  },
  {
    title: "Content",
    items: [
      { title: "News", href: "/dashboard/news", icon: Megaphone, status: "available", summary: "Write and publish news with categories, featured images and SEO metadata." },
      { title: "Articles", href: "/dashboard/articles", icon: Newspaper, status: "available", summary: "Long-form writing with a rich-text editor, tags, drafts and previews." },
      { title: "Pages", href: "/dashboard/pages", icon: FileText, status: "available", summary: "Custom pages such as About, Advertise, Privacy Policy and Terms.", permission: "station.view" },
      { title: "Media Library", href: "/dashboard/media", icon: Images, status: "available", summary: "Secure uploads for artwork, photos and featured images.", permission: "content.write" },
    ],
  },
  {
    title: "Radio",
    items: [
      { title: "Studio", href: "/dashboard/studio", icon: Headphones, status: "available", summary: "One screen for presenters on air: track, listeners, queue, requests and shoutouts.", permission: "community.moderate" },
      { title: "Go Live", href: "/dashboard/live", icon: Podcast, status: "available", summary: "Broadcast from your own computer with the Auvyra Live app for Windows and Mac.", permission: "onair.view" },
      { title: "Listen Again", href: "/dashboard/listen-again", icon: History, status: "available", summary: "Recordings of your live shows, for listeners to catch up on.", permission: "content.publish" },
      { title: "Now Playing", href: "/dashboard/now-playing", icon: Radio, status: "available", summary: "The current track, what is next, live DJ and listeners.", permission: "station.view" },
      { title: "Schedule", href: "/dashboard/schedule", icon: Clock3, status: "available", summary: "A visual weekly schedule with recurring shows, exceptions and special events.", permission: "station.view" },
      { title: "Presenters", href: "/dashboard/presenters", icon: Mic2, status: "available", summary: "Presenter profiles with photos, biographies, social links and shows.", permission: "station.view" },
      { title: "Recently Played", href: "/dashboard/recently-played", icon: ListMusic, status: "available", summary: "A searchable history of what your station has played.", permission: "station.view" },
      { title: "AutoDJ", href: "/dashboard/autodj", icon: Bot, status: "available", summary: "Control broadcasting and the upcoming queue, within your AzuraCast API permissions.", permission: "radio.manage" },
      { title: "Playlists", href: "/dashboard/playlists", icon: Music, status: "available", summary: "See your AzuraCast playlists and switch them on or off.", permission: "radio.manage" },
      { title: "Song Requests", href: "/dashboard/requests", icon: Inbox, status: "available", summary: "Review and moderate listener song requests.", permission: "radio.manage" },
    ],
  },
  {
    title: "Community",
    items: [
      { title: "Shoutouts", href: "/dashboard/shoutouts", icon: MessageCircleHeart, status: "available", summary: "Approve the shoutouts and comments listeners send in.", permission: "community.moderate" },
      { title: "Polls", href: "/dashboard/polls", icon: Vote, status: "available", summary: "Ask listeners a question and see the results live.", permission: "community.manage" },
      { title: "Competitions", href: "/dashboard/competitions", icon: Trophy, status: "available", summary: "Run giveaways, collect entries and draw winners.", permission: "community.manage" },
      { title: "Events", href: "/dashboard/events", icon: Ticket, status: "available", summary: "Publish gigs and meet-ups with tickets and calendar links.", permission: "community.manage" },
      { title: "Newsletter", href: "/dashboard/newsletter", icon: Mails, status: "available", summary: "Write to your subscribers and send it from your own mail server.", permission: "community.manage" },
      { title: "Subscribers", href: "/dashboard/subscribers", icon: Mail, status: "available", summary: "People who signed up for your newsletter.", permission: "community.manage" },
      { title: "Listeners", href: "/dashboard/listeners", icon: UserRound, status: "available", summary: "People with an account on your website.", permission: "community.manage" },
      { title: "Applications", href: "/dashboard/applications", icon: UserPlus, status: "available", summary: "Recruit staff with application forms, review notes and statuses.", permission: "applications.review" },
      { title: "Contact Submissions", href: "/dashboard/contact", icon: MessageSquare, status: "available", summary: "Read messages sent through your public contact form.", permission: "contact.review" },
      { title: "Team Notices", href: "/dashboard/notices", icon: StickyNote, status: "available", summary: "Post messages to the top of your team's dashboards.", permission: "station.manage" },
      { title: "Announcements", href: "/dashboard/announcements", icon: BellRing, status: "available", summary: "Banners for visitors or the team that appear and disappear at set times.", permission: "station.manage" },
      { title: "Team Members", href: "/dashboard/team", icon: Users, status: "available", summary: "See who is on the team and what they are responsible for.", permission: "station.view" },
    ],
  },
  {
    title: "Configuration",
    items: [
      { title: "Site Builder", href: "/builder", icon: Palette, status: "available", summary: "Design your whole website: theme, header, footer, homepage, pages and features.", permission: "appearance.manage" },
      { title: "Listener App", href: "/dashboard/app", icon: Smartphone, status: "available", summary: "How your station looks in the Auvyra app for phones: colour, tabs, and your own links.", permission: "appearance.manage" },
      { title: "Promotions", href: "/dashboard/promotions", icon: Star, status: "available", summary: "Your station, and its events and offers, on auvyra.org's promotions page.", permission: "system.manage" },
      { title: "Seasonal Theme", href: "/dashboard/seasonal", icon: Snowflake, status: "available", summary: "Snow, festive colours, decorations and a Christmas countdown, on the dates you choose.", permission: "appearance.manage" },
      { title: "Navigation", href: "/dashboard/navigation", icon: Menu, status: "available", summary: "Control the menu on your public station website.", permission: "appearance.manage" },
      { title: "Integrations", href: "/dashboard/integrations", icon: Plug, status: "available", summary: "Connect AzuraCast and your mail server, and test each connection.", permission: "integrations.manage" },
      { title: "Station Settings", href: "/dashboard/settings", icon: Globe, status: "available", summary: "Station name, description, time zone and social links.", permission: "station.manage" },
      { title: "User Management", href: "/dashboard/users", icon: Shield, status: "available", summary: "Add people, assign roles and reset passwords.", permission: "users.manage" },
      { title: "Database Settings", href: "/dashboard/database", icon: Database, status: "available", summary: "Read-only health and engine status.", permission: "system.manage" },
      { title: "System Settings", href: "/dashboard/system", icon: Activity, status: "available", summary: "Maintenance mode, search engines, analytics, data retention, backups, export and health checks.", permission: "system.manage" },
      { title: "Import", href: "/dashboard/import", icon: Import, status: "available", summary: "Bring presenters, shows, news, pages and subscribers from WordPress, LibreTime or a spreadsheet.", permission: "system.manage" },
      { title: "Storage", href: "/dashboard/storage", icon: HardDrive, status: "available", summary: "Keep pictures and copies of backups in S3-compatible storage.", permission: "system.manage" },
      { title: "Updates", href: "/dashboard/updates", icon: RefreshCw, status: "available", summary: "See your Auvyra version, and install new ones automatically or by hand.", permission: "system.manage" },
      { title: "Get help", href: "/dashboard/support", icon: LifeBuoy, status: "available", summary: "Tell the Auvyra team about a problem, with a report on how this station is set up.", permission: "system.manage" },
    ],
  },
];

export const dashboardNavItems = dashboardNav.flatMap((group) => group.items);

/** What this role can open. Pages check again on the server, so this only hides dead links. */
export function navForRole(role: UserRole): DashboardNavGroup[] {
  return dashboardNav
    .map((group) => ({ ...group, items: group.items.filter((item) => (!item.permission || can(role, item.permission)) && !item.hiddenFor?.includes(role)) }))
    .filter((group) => group.items.length > 0);
}

export function findNavItem(pathname: string): DashboardNavItem | undefined {
  return dashboardNavItems.find((item) => item.href === pathname);
}

/** The section a path belongs to, so `/dashboard/news/new` still highlights News. */
export function findNavSection(pathname: string): DashboardNavItem | undefined {
  return dashboardNavItems
    .filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .toSorted((a, b) => b.href.length - a.href.length)[0];
}
