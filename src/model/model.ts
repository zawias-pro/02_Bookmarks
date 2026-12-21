// A custom icon is never replaced by an automatic reload.
export type IconSource = 'auto' | 'custom';

export type IconInput = { dataUrl: string; source: IconSource };

export interface LocalBookmark {
  id: string;
  remoteId?: string;
  title: string;
  link: string;
  favicon?: string;
  iconSource?: IconSource;
  // Version of the canonical normalizer; older values need a one-time repair.
  iconVersion?: number;
  order: number;
  categoryId: string;
  updatedAt: string;
}

// A local cache of the synced icon library; its id is the remote record id.
export interface LocalIcon {
  id: string;
  name: string;
  dataUrl: string;
  updatedAt: string;
  normalizerVersion?: number;
}

export interface LocalCategory {
  id: string;
  remoteId?: string;
  name: string;
  parentId: string | null;
  order: number;
  createdAt: string;
  updatedAt: string;
  positions?: Record<string, number>;
}

export interface OutboxMutation {
  id: string;
  collection: 'bookmarks' | 'categories';
  operation: 'create' | 'update' | 'delete';
  entityId: string;
  remoteId?: string;
  snapshot: LocalBookmark | LocalCategory;
  createdAt: string;
}
