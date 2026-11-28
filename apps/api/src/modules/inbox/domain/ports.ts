import type { RoleName } from '@edhas/contracts';

export interface Recipient {
  id: string;
  role: RoleName;
  hqId: string | null;
  zoneId: string | null;
}

/** Inbox's narrow view of Identity; `identity.contract` satisfies it structurally. */
export interface RecipientDirectoryPort {
  listActiveRecipients(): Promise<Recipient[]>;
  /** Names for a mail's recipient list (2026-11-27); unknown ids are left out. */
  getUserSummaries(userIds: string[]): Promise<Array<{ id: string; name: string; employeeCode: string }>>;
}

/** Inbox's narrow view of Territory; `territory.contract` satisfies it structurally. */
export interface TerritoryPort {
  getHq(hqId: string): Promise<{ id: string; status: 'active' | 'inactive' } | null>;
  getZone(zoneId: string): Promise<{ id: string; status: 'active' | 'inactive' } | null>;
}

/** Where attachment files are kept (Cloudinary); the composition root supplies it. */
export interface AttachmentStoragePort {
  upload(file: Buffer, meta: { resourceType: 'image' | 'raw'; extension: string; mimeType: string }): Promise<{ url: string; publicId: string }>;
  remove(publicId: string, resourceType: 'image' | 'raw'): Promise<void>;
}

/** What the phone gets alongside the title and body: `type` names the kind of event, `route` the screen a tap opens. */
export type PushData = Record<string, string>;

/** Inbox's narrow view of the push sender (a nudge to the phone); the composition root supplies it. */
export interface PushPort {
  pushTo(userIds: string[], message: { title: string; body: string; data?: PushData }): Promise<void>;
}
