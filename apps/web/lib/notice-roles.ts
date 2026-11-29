/** Shared with the notice form, so it carries no server code. Owners always see every notice. */
export const NOTICE_ROLES = { administrator: "Administrators", editor: "Editors", writer: "Writers", presenter: "Presenters", viewer: "Viewers" } as const;

export type NoticeRole = keyof typeof NOTICE_ROLES;
