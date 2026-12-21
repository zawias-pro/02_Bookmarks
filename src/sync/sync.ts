import type { ClientResponseError, RecordModel } from 'pocketbase';
import { db, createId } from '../persistence/database.ts';
import { pb } from '../persistence/pocketbase.ts';
import { categoryRows, descendantsOf, planCategoryDelete, planCategoryMove } from '../categories/tree.ts';
import { dataUrlToBlob, dataUrlToFile, normalizeIcon } from '../icons/normalize.ts';
import { resolveIcon } from '../icons/resolve.ts';
import type { IconInput, IconSource, LocalBookmark, LocalCategory, OutboxMutation } from '../model/model.ts';

type RemoteCategory = RecordModel & Pick<LocalCategory, 'name' | 'order'> & { positions?: Record<string, number>; parent?: string };
type RemoteBookmark = RecordModel & Pick<LocalBookmark, 'title' | 'link' | 'favicon' | 'iconSource' | 'iconVersion' | 'order'> & { category?: string };
type Collection = OutboxMutation['collection'];
type Notice = { message: string };
export type IconReloadProgress = { done: number; total: number; reloaded: number; skipped: number };
const currentIconVersion = 2;

const collectionFor = (collection: Collection) => pb.collection<RemoteBookmark | RemoteCategory>(collection);
const isNotFound = (error: unknown) => typeof error === 'object' && error !== null && 'status' in error && error.status === 404;
// PocketBase refuses a category delete with 400 while any bookmark still points at it.
const isRefusedDelete = (error: unknown) => typeof error === 'object' && error !== null && 'status' in error && error.status === 400;
// A 400 means PocketBase validated the record and refused it, so resending the same fields cannot help.
const isRefusedRecord = (error: unknown) => (error as ClientResponseError)?.status === 400;
const userId = () => {
  if (!pb.authStore.isValid || !pb.authStore.record) throw new Error('Sign in to PocketBase before syncing.');
  return pb.authStore.record.id;
};
const localByRemote = async (collection: Collection, remoteId: string) =>
  collection === 'bookmarks'
    ? (await db.bookmarks.where('remoteId').equals(remoteId).first())
    : (await db.categories.where('remoteId').equals(remoteId).first());

const faviconUrl = (bookmark: RemoteBookmark) => {
  if (!bookmark.favicon) return undefined;
  if (bookmark.favicon.startsWith('data:')) return bookmark.favicon;
  const url = pb.files.getURL(bookmark, bookmark.favicon);
  // The service worker caches icon files for a week, so a changed icon needs a new URL.
  const separator = url.includes('?') ? '&' : '?';
  return bookmark.updated ? `${url}${separator}v=${encodeURIComponent(bookmark.updated)}` : url;
};

// A stored icon may be an old data url or a PocketBase file; normalizing it gives comparable bytes.
const canonicalStoredIcon = async (favicon: string | undefined) => {
  if (!favicon) return undefined;
  try {
    const blob = favicon.startsWith('data:')
      ? await dataUrlToBlob(favicon)
      : await fetch(favicon).then(async (response) => response.ok ? await response.blob() : undefined);
    return blob ? (await normalizeIcon(blob)).dataUrl : undefined;
  } catch {
    return undefined;
  }
};

const remoteCategoryId = async (categoryId: string) => {
  const category = await db.categories.get(categoryId);
  if (!category) throw new Error(`Cannot sync bookmark because category ${categoryId} does not exist locally.`);
  if (!category.remoteId) throw new Error(`Cannot sync bookmark because category "${category.name}" has not synced yet.`);
  return category.remoteId;
};

const remoteParentId = async (parentId: string | null) => {
  if (parentId === null) return '';
  const parent = await db.categories.get(parentId);
  if (!parent) throw new Error(`Cannot sync category because its parent ${parentId} does not exist locally.`);
  if (!parent.remoteId) throw new Error(`Cannot sync category because its parent "${parent.name}" has not synced yet.`);
  return parent.remoteId;
};

const bookmarkFormData = async (snapshot: LocalBookmark, user?: string) => {
  const data = new FormData();
  data.set('title', snapshot.title);
  data.set('link', snapshot.link);
  data.set('order', String(snapshot.order));
  data.set('iconSource', snapshot.iconSource === 'custom' ? 'custom' : 'auto');
  data.set('iconVersion', String(snapshot.iconVersion ?? 0));
  data.set('category', await remoteCategoryId(snapshot.categoryId));
  if (user) data.set('user', user);
  if (snapshot.favicon?.startsWith('data:')) {
    const favicon = snapshot.iconVersion === currentIconVersion
      ? snapshot.favicon
      : (await normalizeIcon(await dataUrlToBlob(snapshot.favicon))).dataUrl;
    data.set('favicon', await dataUrlToFile(favicon));
  }
  return data;
};

// Slots are stored against local bookmark ids but shared as remote ids, the only key both devices know.
const remotePositionKeys = async (positions: Record<string, number>) => {
  const ids = Object.keys(positions);
  if (ids.length === 0) return {};
  const bookmarks = await db.bookmarks.bulkGet(ids);
  return Object.fromEntries(ids.flatMap((id, index) => {
    const remoteId = bookmarks[index]?.remoteId;
    return remoteId ? [[remoteId, positions[id]] as [string, number]] : [];
  }));
};

const categoryFormData = async (snapshot: LocalCategory) => ({
  name: snapshot.name,
  order: snapshot.order,
  parent: await remoteParentId(snapshot.parentId),
  positions: JSON.stringify(await remotePositionKeys(snapshot.positions ?? {})),
});

const enqueue = async (mutation: Omit<OutboxMutation, 'id' | 'createdAt'>) => {
  const previous = await db.outbox.where('entityId').equals(mutation.entityId).toArray();
  const createMutation = previous.find((item) => item.operation === 'create');
  await db.outbox.bulkDelete(previous.map((item) => item.id));
  // A pending create means the entity never reached the server, so deleting it needs no remote call.
  if (createMutation && mutation.operation === 'delete') return;
  await db.outbox.add({
    ...mutation,
    operation: createMutation ? 'create' : mutation.operation,
    remoteId: createMutation ? undefined : mutation.remoteId,
    id: createId(),
    createdAt: createMutation?.createdAt ?? new Date().toISOString(),
  });
};

const createCategory = async (name: string) => {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Category name cannot be empty.');
  const id = createId();
  await db.transaction('rw', db.categories, db.outbox, async () => {
    const now = new Date().toISOString();
    const topLevel = await db.categories.filter((item) => item.parentId === null).toArray();
    const category: LocalCategory = {
      id,
      name: trimmed,
      parentId: null,
      order: topLevel.reduce((last, item) => Math.max(last, item.order), -1) + 1,
      createdAt: now,
      updatedAt: now,
    };
    await db.categories.add(category);
    await enqueue({ collection: 'categories', operation: 'create', entityId: category.id, snapshot: category });
  });
  void syncNow();
  return id;
};

const updateCategory = async (id: string, name: string) => {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Category name cannot be empty.');
  await db.transaction('rw', db.categories, db.outbox, async () => {
    const category = await db.categories.get(id);
    if (!category) throw new Error('Cannot update category because it does not exist locally.');
    const updated = { ...category, name: trimmed, updatedAt: new Date().toISOString() };
    await db.categories.put(updated);
    await enqueue({ collection: 'categories', operation: category.remoteId ? 'update' : 'create', entityId: id, remoteId: category.remoteId, snapshot: updated });
  });
  void syncNow();
};

const deleteCategory = async (id: string) => {
  await db.transaction('rw', db.categories, db.bookmarks, db.outbox, async () => {
    const categories = await db.categories.toArray();
    const category = categories.find((item) => item.id === id);
    if (!category) throw new Error('Cannot delete category because it does not exist locally.');
    if (categories.length === 1) throw new Error('The last category cannot be deleted.');
    if (await db.bookmarks.where('categoryId').equals(id).count() > 0) {
      throw new Error('A category that still has bookmarks cannot be deleted. Move or delete them first.');
    }
    // Sub-categories survive their parent: they take its place among its siblings.
    for (const move of planCategoryDelete(categories, id)) {
      const child = categories.find((item) => item.id === move.id);
      if (!child) throw new Error(`Cannot delete category because its child ${move.id} does not exist locally.`);
      const updated = { ...child, ...move, updatedAt: new Date().toISOString() };
      await db.categories.put(updated);
      await enqueue({ collection: 'categories', operation: child.remoteId ? 'update' : 'create', entityId: child.id, remoteId: child.remoteId, snapshot: updated });
    }
    await db.categories.delete(id);
    await enqueue({ collection: 'categories', operation: 'delete', entityId: id, remoteId: category.remoteId, snapshot: category });
  });
  void syncNow();
};

const moveCategory = async (id: string, parentId: string | null, index: number) => {
  await db.transaction('rw', db.categories, db.outbox, async () => {
    const categories = await db.categories.toArray();
    const now = new Date().toISOString();
    for (const move of planCategoryMove(categories, id, parentId, index)) {
      const category = categories.find((item) => item.id === move.id);
      if (!category) throw new Error(`Cannot move category because ${move.id} does not exist locally.`);
      const updated = { ...category, ...move, updatedAt: now };
      await db.categories.put(updated);
      await enqueue({ collection: 'categories', operation: category.remoteId ? 'update' : 'create', entityId: category.id, remoteId: category.remoteId, snapshot: updated });
    }
  });
  void syncNow();
};

const moveCategoryBookmark = async (categoryId: string, bookmarkId: string, slot: number, layout: Record<string, number>) => {
  if (!Number.isInteger(slot) || slot < 1) throw new Error('Bookmark slot must be a positive integer.');
  await db.transaction('rw', db.categories, db.bookmarks, db.outbox, async () => {
    const category = await db.categories.get(categoryId);
    if (!category) throw new Error('Cannot move bookmark because its category does not exist locally.');
    const entries = Object.entries(category.positions ?? {});
    const live = (await db.bookmarks.bulkGet(entries.map(([id]) => id))).flatMap((bookmark) => bookmark && bookmark.categoryId === categoryId ? [bookmark.id] : []);
    const positions = Object.fromEntries(entries.filter(([id]) => live.includes(id)));
    // Persist the layout that is on screen so untouched bookmarks keep their slot.
    const merged = { ...positions, ...layout, [bookmarkId]: slot };
    if (Object.entries(merged).some(([id, value]) => value === slot && id !== bookmarkId)) throw new Error('Cannot move bookmark because the target slot is occupied.');
    const updated = { ...category, positions: merged, updatedAt: new Date().toISOString() };
    await db.categories.put(updated);
    await enqueue({ collection: 'categories', operation: category.remoteId ? 'update' : 'create', entityId: categoryId, remoteId: category.remoteId, snapshot: updated });
  });
  void syncNow();
};

const saveBookmarkIcon = async (bookmark: LocalBookmark, favicon: string, iconSource: IconSource) => {
  const updated = { ...bookmark, favicon, iconSource, iconVersion: currentIconVersion, updatedAt: new Date().toISOString() };
  await db.transaction('rw', db.bookmarks, db.outbox, async () => {
    await db.bookmarks.put(updated);
    await enqueue({ collection: 'bookmarks', operation: bookmark.remoteId ? 'update' : 'create', entityId: bookmark.id, remoteId: bookmark.remoteId, snapshot: updated });
  });
};

const markIconProcessed = async (bookmark: LocalBookmark) => {
  const updated = { ...bookmark, iconVersion: currentIconVersion, updatedAt: new Date().toISOString() };
  await db.transaction('rw', db.bookmarks, db.outbox, async () => {
    await db.bookmarks.put(updated);
    await enqueue({ collection: 'bookmarks', operation: bookmark.remoteId ? 'update' : 'create', entityId: bookmark.id, remoteId: bookmark.remoteId, snapshot: updated });
  });
};

// Re-read the row before writing: a background repair must not overwrite an edit made while it fetched.
const commitIcon = async (bookmark: LocalBookmark, favicon: string, iconSource: IconSource, onlyUnprocessed = false) => {
  const latest = await db.bookmarks.get(bookmark.id);
  if (!latest || latest.link !== bookmark.link) return false;
  if (onlyUnprocessed && (latest.iconVersion ?? 0) >= currentIconVersion) return false;
  if (latest.iconSource === 'custom' && iconSource === 'auto') return false;
  await saveBookmarkIcon(latest, favicon, iconSource);
  return true;
};

const commitIconProcessed = async (bookmark: LocalBookmark) => {
  const latest = await db.bookmarks.get(bookmark.id);
  if (!latest || latest.link !== bookmark.link || (latest.iconVersion ?? 0) >= currentIconVersion) return false;
  await markIconProcessed(latest);
  return true;
};

const createBookmark = async (input: {
  title: string;
  link: string;
  categoryId: string;
  // undefined tries auto resolution; null means the form already tried and failed;
  // an object carries the normalized bytes from the resolver or a manual upload.
  icon?: IconInput | null;
}) => {
  const title = input.title.trim();
  const link = input.link.trim();
  if (!title || !link) throw new Error('Bookmark title and URL cannot be empty.');
  if (!input.categoryId) throw new Error('Create a category before adding a bookmark.');
  let favicon: string | undefined;
  let iconSource: IconSource = 'auto';
  let iconVersion = currentIconVersion;
  if (input.icon === null) {
    favicon = undefined;
  } else if (input.icon) {
    favicon = input.icon.dataUrl;
    iconSource = input.icon.source;
  } else if (navigator.onLine === false) {
    iconVersion = 0;
  } else {
    favicon = await resolveIcon(link);
  }
  const id = createId();
  await db.transaction('rw', db.bookmarks, db.outbox, async () => {
    const last = await db.bookmarks.orderBy('order').last();
    const bookmark: LocalBookmark = {
      id,
      title,
      link,
      favicon,
      iconSource,
      iconVersion,
      categoryId: input.categoryId,
      order: (last?.order ?? 0) + 1,
      updatedAt: new Date().toISOString(),
    };
    await db.bookmarks.add(bookmark);
    await enqueue({ collection: 'bookmarks', operation: 'create', entityId: bookmark.id, snapshot: bookmark });
  });
  void syncNow();
  return id;
};

const refreshBookmarkIcon = async (id: string) => {
  const bookmark = await db.bookmarks.get(id);
  if (!bookmark) throw new Error('Cannot refresh the bookmark icon because the bookmark does not exist locally.');
  if (!pb.authStore.isValid) throw new Error('Sign in to PocketBase before refreshing the bookmark icon.');
  if (navigator.onLine === false) throw new Error('Connect to the internet before refreshing the bookmark icon.');
  const favicon = await resolveIcon(bookmark.link);
  if (!favicon) throw new Error('This site exposes no readable icon. Upload one instead.');
  const current = await canonicalStoredIcon(bookmark.favicon);
  if (favicon !== current || (bookmark.iconVersion ?? 0) < currentIconVersion) await saveBookmarkIcon(bookmark, favicon, 'auto');
  void syncNow();
  return favicon;
};

const setBookmarkIcon = async (id: string, dataUrl: string) => {
  const bookmark = await db.bookmarks.get(id);
  if (!bookmark) throw new Error('Cannot set the bookmark icon because the bookmark does not exist locally.');
  const normalized = (await normalizeIcon(await dataUrlToBlob(dataUrl))).dataUrl;
  await saveBookmarkIcon(bookmark, normalized, 'custom');
  void syncNow();
};

// Four in flight keep a reload moving without flooding the proxy routes with parallel fetches.
const iconBatchSize = 4;

const reloadFavicons = async (onProgress?: (progress: IconReloadProgress) => void, signal?: AbortSignal) => {
  if (!pb.authStore.isValid) throw new Error('Sign in to PocketBase before reloading icons.');
  if (navigator.onLine === false) throw new Error('Connect to the internet before loading bookmark icons.');
  await syncNow();
  const bookmarks = await db.bookmarks.toArray();
  let reloaded = 0;
  let skipped = 0;
  let changed = 0;
  const reloadOne = async (bookmark: LocalBookmark) => {
    if (bookmark.iconSource === 'custom') {
      if ((bookmark.iconVersion ?? 0) >= currentIconVersion) {
        skipped += 1;
        return;
      }
      const current = await canonicalStoredIcon(bookmark.favicon);
      if (current) {
        if (await commitIcon(bookmark, current, 'custom', true)) {
          reloaded += 1;
          changed += 1;
        }
      } else if (await commitIconProcessed(bookmark)) {
        changed += 1;
      }
      return;
    }
    const favicon = await resolveIcon(bookmark.link, signal);
    if (favicon) {
      const current = await canonicalStoredIcon(bookmark.favicon);
      if (favicon !== current || (bookmark.iconVersion ?? 0) < currentIconVersion) {
        if (await commitIcon(bookmark, favicon, 'auto')) {
          reloaded += 1;
          changed += 1;
        }
      }
      return;
    }
    if ((bookmark.iconVersion ?? 0) >= currentIconVersion) return;
    const current = await canonicalStoredIcon(bookmark.favicon);
    if (current) {
      if (await commitIcon(bookmark, current, 'auto', true)) {
        reloaded += 1;
        changed += 1;
      }
    } else if (await commitIconProcessed(bookmark)) {
      changed += 1;
    }
  };
  for (let index = 0; index < bookmarks.length; index += iconBatchSize) {
    if (signal?.aborted) break;
    await Promise.all(bookmarks.slice(index, index + iconBatchSize).map(reloadOne));
    onProgress?.({ done: Math.min(index + iconBatchSize, bookmarks.length), total: bookmarks.length, reloaded, skipped });
  }
  if (changed > 0) await syncNow();
  return { reloaded, skipped };
};

// One-time upgrade of records saved before the canonical png format; iconVersion makes it stop.
let activeRepair: Promise<void> | undefined;
const repairLegacyIcons = () => {
  if (activeRepair) return activeRepair;
  const work = (async () => {
    if (!pb.authStore.isValid || navigator.onLine === false) return;
    const bookmarks = (await db.bookmarks.toArray()).filter((bookmark) => (bookmark.iconVersion ?? 0) < currentIconVersion);
    if (bookmarks.length === 0) return;
    let changed = 0;
    const repairOne = async (bookmark: LocalBookmark) => {
      if (bookmark.iconSource === 'custom') {
        const current = await canonicalStoredIcon(bookmark.favicon);
        if (current) {
          if (await commitIcon(bookmark, current, 'custom', true)) changed += 1;
        } else if (await commitIconProcessed(bookmark)) {
          changed += 1;
        }
        return;
      }
      const favicon = await resolveIcon(bookmark.link);
      if (favicon) {
        if (await commitIcon(bookmark, favicon, 'auto', true)) changed += 1;
        return;
      }
      const current = await canonicalStoredIcon(bookmark.favicon);
      if (current) {
        if (await commitIcon(bookmark, current, 'auto', true)) changed += 1;
      } else if (await commitIconProcessed(bookmark)) {
        changed += 1;
      }
    };
    for (let index = 0; index < bookmarks.length; index += iconBatchSize) {
      await Promise.all(bookmarks.slice(index, index + iconBatchSize).map(repairOne));
    }
    if (changed > 0) await syncNow();
  })();
  const release = () => { activeRepair = undefined; };
  work.then(release, release);
  activeRepair = work;
  return work;
};

const updateBookmark = async (id: string, input: { title: string; link: string; categoryId: string; icon?: IconInput }) => {
  const title = input.title.trim();
  const link = input.link.trim();
  if (!title || !link) throw new Error('Bookmark title and URL cannot be empty.');
  if (!input.categoryId) throw new Error('A bookmark must belong to a category.');
  const iconFields = input.icon
    ? {
      favicon: (await normalizeIcon(await dataUrlToBlob(input.icon.dataUrl))).dataUrl,
      iconSource: input.icon.source,
      iconVersion: currentIconVersion,
    }
    : undefined;
  await db.transaction('rw', db.bookmarks, db.outbox, async () => {
    const bookmark = await db.bookmarks.get(id);
    if (!bookmark) throw new Error('Cannot update bookmark because it does not exist locally.');
    const updated = { ...bookmark, title, link, categoryId: input.categoryId, ...iconFields, updatedAt: new Date().toISOString() };
    await db.bookmarks.put(updated);
    await enqueue({ collection: 'bookmarks', operation: bookmark.remoteId ? 'update' : 'create', entityId: id, remoteId: bookmark.remoteId, snapshot: updated });
  });
  void syncNow();
};

const deleteBookmark = async (id: string) => {
  await db.transaction('rw', db.bookmarks, db.outbox, async () => {
    const bookmark = await db.bookmarks.get(id);
    if (!bookmark) throw new Error('Cannot delete bookmark because it does not exist locally.');
    await db.bookmarks.delete(id);
    await enqueue({ collection: 'bookmarks', operation: 'delete', entityId: id, remoteId: bookmark.remoteId, snapshot: bookmark });
  });
  void syncNow();
};

const createRemote = async (mutation: OutboxMutation, snapshot: LocalBookmark | LocalCategory) => {
  if (mutation.collection === 'categories') {
    return collectionFor(mutation.collection).create({ ...await categoryFormData(snapshot as LocalCategory), user: userId() });
  }
  const bookmark = snapshot as LocalBookmark;
  return collectionFor(mutation.collection).create(await bookmarkFormData(bookmark, userId()));
};

const processMutation = async (mutation: OutboxMutation, notice: (notice: Notice) => void) => {
  if (mutation.operation === 'create') {
    const remote = await createRemote(mutation, mutation.snapshot);
    const remoteFavicon = mutation.collection === 'bookmarks' ? faviconUrl(remote as RemoteBookmark) : undefined;
    if (mutation.collection === 'bookmarks' && (mutation.snapshot as LocalBookmark).favicon?.startsWith('data:') && (!remoteFavicon || remoteFavicon.startsWith('data:'))) {
      throw new Error('PocketBase did not store the bookmark icon as a file.');
    }
    await db.transaction('rw', db.bookmarks, db.categories, db.outbox, async () => {
      if (mutation.collection === 'bookmarks') await db.bookmarks.update(mutation.entityId, { remoteId: remote.id, favicon: remoteFavicon ?? (mutation.snapshot as LocalBookmark).favicon, updatedAt: remote.updated });
      else await db.categories.update(mutation.entityId, { remoteId: remote.id, updatedAt: remote.updated });
      await db.outbox.delete(mutation.id);
    });
    return;
  }
  let remote: RemoteBookmark | RemoteCategory;
  try {
    remote = await collectionFor(mutation.collection).getOne(mutation.remoteId!);
  } catch (error) {
    if (!isNotFound(error)) throw error;
    // The record is gone on the server, so the pull that follows removes the local one.
    await db.outbox.delete(mutation.id);
    return;
  }
  if (mutation.operation === 'delete') {
    try {
      await collectionFor(mutation.collection).delete(mutation.remoteId!);
    } catch (error) {
      if (mutation.collection !== 'categories' || !isRefusedDelete(error)) throw error;
      // Another device gave this category bookmarks, so the server keeps it. Dropping the mutation
      // lets the pull that follows restore the category instead of blocking sync forever.
      await db.outbox.delete(mutation.id);
      notice({ message: `Category "${(mutation.snapshot as LocalCategory).name}" still holds bookmarks on another device and was restored.` });
      return;
    }
  }
  const sendUpdate = async () => collectionFor(mutation.collection).update(mutation.remoteId!, mutation.collection === 'bookmarks'
    ? await bookmarkFormData(mutation.snapshot as LocalBookmark)
    : await categoryFormData(mutation.snapshot as LocalCategory));
  const updatedRemote = mutation.operation === 'delete' ? undefined : await sendUpdate();
  const remoteFavicon = mutation.collection === 'bookmarks' && updatedRemote ? faviconUrl(updatedRemote as RemoteBookmark) : undefined;
  if (mutation.collection === 'bookmarks' && (mutation.snapshot as LocalBookmark).favicon?.startsWith('data:') && (!remoteFavicon || remoteFavicon.startsWith('data:'))) {
    throw new Error('PocketBase did not store the bookmark icon as a file.');
  }
  await db.transaction('rw', db.bookmarks, db.categories, db.outbox, async () => {
    if (mutation.collection === 'bookmarks') {
      if (mutation.operation === 'delete') await db.bookmarks.delete(mutation.entityId);
      else await db.bookmarks.update(mutation.entityId, { favicon: remoteFavicon ?? (mutation.snapshot as LocalBookmark).favicon, updatedAt: updatedRemote?.updated ?? remote.updated });
    } else {
      if (mutation.operation === 'delete') await db.categories.delete(mutation.entityId);
      else await db.categories.update(mutation.entityId, { updatedAt: updatedRemote?.updated ?? remote.updated });
    }
    await db.outbox.delete(mutation.id);
  });
};

const pull = async () => {
  const uid = userId();
  const [remoteBookmarks, remoteCategories, pending] = await Promise.all([
    pb.collection<RemoteBookmark>('bookmarks').getFullList({ filter: `user = "${uid}"` }),
    pb.collection<RemoteCategory>('categories').getFullList({ filter: `user = "${uid}"` }),
    db.outbox.toArray(),
  ]);
  const pendingRemoteIds = new Set(pending.map((item) => item.remoteId).filter((id): id is string => Boolean(id)));
  const remotePositionMaps: { categoryId: string; positions: Record<string, number> }[] = [];
  const remoteParents: { categoryId: string; parentRemoteId: string }[] = [];
  for (const remote of remoteCategories) {
    if (pendingRemoteIds.has(remote.id)) continue;
    const local = await localByRemote('categories', remote.id);
    const categoryId = local?.id ?? remote.id;
    if (local) await db.categories.update(local.id, { name: remote.name, order: remote.order, updatedAt: remote.updated });
    else await db.categories.put({ id: categoryId, remoteId: remote.id, name: remote.name, parentId: null, order: remote.order, createdAt: remote.created, updatedAt: remote.updated });
    if (remote.parent) remoteParents.push({ categoryId, parentRemoteId: remote.parent });
    remotePositionMaps.push({ categoryId, positions: remote.positions ?? {} });
  }
  // Parents are shared as remote ids, and a parent can arrive after its child.
  const localCategories = await db.categories.toArray();
  for (const { categoryId, parentRemoteId } of remoteParents) {
    const parent = await localByRemote('categories', parentRemoteId);
    // Two devices can each nest the other's category; keeping the second would lock both in place.
    if (parent && descendantsOf(localCategories, categoryId).has(parent.id)) continue;
    await db.categories.update(categoryId, { parentId: parent?.id ?? null });
    const local = localCategories.find((category) => category.id === categoryId);
    if (local) local.parentId = parent?.id ?? null;
  }
  for (const remote of remoteBookmarks) {
    if (pendingRemoteIds.has(remote.id)) continue;
    if (!remote.category) throw new Error(`Bookmark "${remote.title}" has no category on the server.`);
    const category = await localByRemote('categories', remote.category);
    if (!category) throw new Error(`Cannot import bookmark "${remote.title}" because its category is missing.`);
    const local = await localByRemote('bookmarks', remote.id);
    const existingFavicon = local && 'favicon' in local ? local.favicon : undefined;
    const favicon = faviconUrl(remote);
    const iconSource: IconSource = remote.iconSource === 'custom' ? 'custom' : 'auto';
    const iconVersion = typeof remote.iconVersion === 'number' ? remote.iconVersion : 0;
    const value = { title: remote.title, link: remote.link, favicon: favicon ?? existingFavicon, iconSource, iconVersion, order: remote.order, categoryId: category.id, updatedAt: remote.updated };
    if (local) await db.bookmarks.update(local.id, value);
    else await db.bookmarks.put({ id: remote.id, remoteId: remote.id, ...value });
  }
  // Bookmarks go first, or a stale category still holding them blocks the pull forever.
  const remoteBookmarkIds = new Set(remoteBookmarks.map((bookmark) => bookmark.id));
  for (const local of await db.bookmarks.toArray()) {
    if (local.remoteId && !pendingRemoteIds.has(local.remoteId) && !remoteBookmarkIds.has(local.remoteId)) await db.bookmarks.delete(local.id);
  }
  const remoteCategoryIds = new Set(remoteCategories.map((category) => category.id));
  for (const local of await db.categories.toArray()) {
    if (!local.remoteId || pendingRemoteIds.has(local.remoteId) || remoteCategoryIds.has(local.remoteId)) continue;
    await db.transaction('rw', db.categories, db.bookmarks, async () => {
      if (await db.bookmarks.where('categoryId').equals(local.id).count() > 0) {
        throw new Error(`Cannot remove category "${local.name}" because bookmarks still point to it.`);
      }
      await db.categories.delete(local.id);
    });
  }
  // Slots arrive keyed by remote bookmark ids; local ids differ only for bookmarks this device created.
  const localBookmarks = await db.bookmarks.toArray();
  const bookmarkByKey = new Map<string, LocalBookmark>();
  for (const bookmark of localBookmarks) {
    bookmarkByKey.set(bookmark.id, bookmark);
    if (bookmark.remoteId) bookmarkByKey.set(bookmark.remoteId, bookmark);
  }
  for (const entry of remotePositionMaps) {
    const local = await db.categories.get(entry.categoryId);
    // Keep local slots the remote map cannot express (a bookmark that had no remote id when the map was pushed).
    const kept = Object.entries(local?.positions ?? {}).flatMap(([id, slot]) => {
      const bookmark = bookmarkByKey.get(id);
      return bookmark && bookmark.categoryId === entry.categoryId ? [[id, slot] as [string, number]] : [];
    });
    const translated = Object.entries(entry.positions).flatMap(([key, slot]) => {
      const bookmark = bookmarkByKey.get(key);
      return bookmark && bookmark.categoryId === entry.categoryId ? [[bookmark.id, slot] as [string, number]] : [];
    });
    await db.categories.update(entry.categoryId, { positions: { ...Object.fromEntries(kept), ...Object.fromEntries(translated) } });
  }
  return;
};

let activeSync: Promise<void> | undefined;
let activeWork: Promise<void> | undefined;
// A refused record stays pending, so it is reported once instead of on every sync.
const announcedRefusals = new Set<string>();
const withTimeout = async <T>(promise: Promise<T>, timeoutMs: number) => {
  let timeoutId: number | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timeoutId = window.setTimeout(() => reject(new Error('Sync request timed out.')), timeoutMs);
      }),
    ]);
  } finally {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
  }
};
const runWorker = async () => {
  if (!pb.authStore.isValid) {
    if (pb.authStore.record) pb.authStore.clear();
    return;
  }
  const notices: Notice[] = [];
  const mutations = await db.outbox.orderBy('createdAt').toArray();
  // A category that names a parent must reach the server after that parent exists there.
  const ranks = new Map(categoryRows(await db.categories.toArray()).map(({ category }, index) => [category.id, index]));
  const rankOf = (mutation: OutboxMutation) => ranks.get(mutation.entityId) ?? ranks.size;
  const orderedMutations = [
    ...mutations.filter((mutation) => mutation.collection === 'categories').sort((left, right) => rankOf(left) - rankOf(right)),
    ...mutations.filter((mutation) => mutation.collection === 'bookmarks'),
  ];
  let failure: unknown;
  for (const mutation of orderedMutations) {
    try {
      await processMutation(mutation, (notice) => notices.push(notice));
    } catch (error) {
      // One rejected record must not hold back the rest of the queue; pending records stay pending.
      if (!isRefusedRecord(error)) {
        failure ??= error;
        continue;
      }
      if (announcedRefusals.has(mutation.id)) continue;
      announcedRefusals.add(mutation.id);
      const snapshot = mutation.snapshot as LocalBookmark | LocalCategory;
      const label = 'title' in snapshot ? snapshot.title : snapshot.name;
      notices.push({ message: `The server refused "${label}"; it stays on this device.` });
    }
  }
  await pull();
  for (const notice of notices) window.dispatchEvent(new CustomEvent('sync-notice', { detail: notice }));
  if (failure) throw failure;
};
const syncNow = () => {
  if (activeSync) return activeSync;
  const work = runWorker();
  activeWork = work;
  // The timeout only rejects the caller, so the worker stays locked until it really ends: a second
  // run over the same outbox rows would create the same records twice on the server.
  const release = () => { activeSync = undefined; activeWork = undefined; };
  work.then(release, release);
  activeSync = withTimeout(work, 15_000);
  return activeSync;
};

const forceResyncAll = async () => {
  if (!pb.authStore.isValid || !pb.authStore.record) throw new Error('Sign in to PocketBase before syncing.');
  if (navigator.onLine === false) throw new Error('Connect to the internet before forcing a re-sync.');
  // Wait for the worker itself, not its timeout, so a reset cannot clear rows mid-sync.
  await activeWork?.catch(() => undefined);
  await db.transaction('rw', db.bookmarks, db.categories, db.icons, db.outbox, async () => {
    await db.bookmarks.clear();
    await db.categories.clear();
    await db.icons.clear();
    await db.outbox.clear();
  });
  const synced = await syncNow();
  void repairLegacyIcons();
  return synced;
};

export { createBookmark, createCategory, deleteBookmark, deleteCategory, forceResyncAll, moveCategory, moveCategoryBookmark, refreshBookmarkIcon, reloadFavicons, repairLegacyIcons, setBookmarkIcon, syncNow, updateBookmark, updateCategory };
