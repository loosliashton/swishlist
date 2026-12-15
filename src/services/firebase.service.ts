import { Injectable, NgZone } from '@angular/core';
import { app } from 'src/environments/environment';
import {
  collection,
  getDoc,
  getDocs,
  getFirestore,
  initializeFirestore,
  addDoc,
  query,
  where,
  doc,
  updateDoc,
  deleteDoc,
  setDoc,
  FieldPath,
  deleteField,
} from 'firebase/firestore';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  User as FirebaseAuthUser,
} from 'firebase/auth';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { BehaviorSubject, filter, firstValueFrom } from 'rxjs';
import { User } from '../models/user';
import { List, ListType, SearchableListResult } from '../models/list';
import { Item } from '../models/item';
import { StorageService } from './storage.service';

let db: ReturnType<typeof getFirestore>;
try {
  db = initializeFirestore(app, {
    experimentalAutoDetectLongPolling: true,
  });
} catch {
  db = getFirestore(app);
}
const auth = getAuth(app);
const functions = getFunctions(app);

@Injectable({
  providedIn: 'root',
})
export class FirebaseService {
  private readonly USERS_COL = 'users';
  private readonly LISTS_COL = 'lists';
  private readonly SHORT_URLS_COL = 'shortUrls';
  private readonly MAX_RECENT_LISTS = 30;

  private currentUserSubject = new BehaviorSubject<User | null>(null);
  currentUser$ = this.currentUserSubject.asObservable();

  private authReadySubject = new BehaviorSubject<boolean>(false);
  authReady$ = this.authReadySubject.asObservable();

  private authResolutionPromises: Map<string, Promise<User | null>> = new Map();
  private listCache = new Map<string, List>();
  private userCache = new Map<string, User>();
  private pendingRecentListsWrite: Promise<void> = Promise.resolve();
  private pendingSpoilerChoicesWrite: Promise<void> = Promise.resolve();

  constructor(
    private ngZone: NgZone,
    private storageService: StorageService,
  ) {
    onAuthStateChanged(auth, async (authUser) => {
      try {
        if (authUser) {
          const user = await this.resolveOrCreateUserForAuth(authUser);
          this.ngZone.run(() => this.currentUserSubject.next(user));
        } else {
          this.ngZone.run(() => this.currentUserSubject.next(null));
        }
      } catch (error) {
        console.error('Error resolving authenticated user:', error);
        this.ngZone.run(() => this.currentUserSubject.next(null));
      } finally {
        if (!this.authReadySubject.value) {
          this.ngZone.run(() => this.authReadySubject.next(true));
        }
      }
    });
  }

  get currentUser(): User | null {
    return this.currentUserSubject.value;
  }

  get isAuthReady(): boolean {
    return this.authReadySubject.value;
  }

  async waitForAuthReady(): Promise<User | null> {
    if (!this.authReadySubject.value) {
      await firstValueFrom(this.authReady$.pipe(filter((ready) => ready)));
    }
    return this.currentUserSubject.value;
  }

  normalizeEmail(email: string): string {
    const clean = (email || '').toLowerCase().trim();
    const parts = clean.split('@');
    if (parts.length !== 2) return clean;
    const [local, domain] = parts;
    if (domain === 'gmail.com' || domain === 'googlemail.com') {
      return `${local.replace(/\./g, '')}@gmail.com`;
    }
    return clean;
  }

  async signInWithGoogle(): Promise<User | null> {
    const provider = new GoogleAuthProvider();
    const result = await signInWithPopup(auth, provider);
    const user = await this.resolveOrCreateUserForAuth(result.user);
    this.ngZone.run(() => this.currentUserSubject.next(user));
    return user;
  }

  async signOutUser(): Promise<void> {
    await signOut(auth);
    this.ngZone.run(() => this.currentUserSubject.next(null));
  }

  async refreshCurrentUser(): Promise<User | null> {
    await Promise.all([
      this.pendingRecentListsWrite.catch(() => {}),
      this.pendingSpoilerChoicesWrite.catch(() => {}),
    ]);
    const current = this.currentUserSubject.value;
    if (!current?.id) return null;
    const fresh = await this.getUserById(current.id);
    this.ngZone.run(() => this.currentUserSubject.next(fresh));
    return fresh;
  }

  private cloneList(list: List): List {
    return {
      ...list,
      ...(list.items ? { items: list.items.map((item) => ({ ...item })) } : {}),
    };
  }

  cacheList(list: List | null | undefined): void {
    if (list?.id) {
      this.listCache.set(list.id, this.cloneList(list));
    }
  }

  cacheUser(user: User | null | undefined): void {
    if (user?.id) {
      this.userCache.set(user.id, {
        ...user,
        ...(user.recentLists ? { recentLists: { ...user.recentLists } } : {}),
        ...(user.savedListLastViewed
          ? { savedListLastViewed: { ...user.savedListLastViewed } }
          : {}),
        ...(user.spoilerChoices
          ? { spoilerChoices: { ...user.spoilerChoices } }
          : {}),
      });
    }
  }

  getCachedLists(user: User, saved: boolean): List[] | null {
    const listIds = this.sortListIdsByLastOpened(
      saved ? user.savedLists : user.lists,
      user,
    );
    return this.getCachedListsFromIds(listIds);
  }

  getCachedListsFromIds(listIds: string[]): List[] | null {
    if (!listIds || listIds.length === 0) return [];
    const result: List[] = [];
    for (const id of listIds) {
      const cached = this.listCache.get(id);
      if (!cached) return null;
      result.push(this.cloneList(cached));
    }
    return result;
  }

  getCachedListsWithCreators(
    listIds: string[],
  ): { list: List; creator: User | null }[] | null {
    if (!listIds || listIds.length === 0) return [];
    const lists = this.getCachedListsFromIds(listIds);
    if (!lists) return null;
    const result: { list: List; creator: User | null }[] = [];
    for (const list of lists) {
      const creator = this.userCache.get(list.creatorID) ?? null;
      if (!creator) return null;
      result.push({ list, creator });
    }
    return result;
  }

  private patchCurrentUser(userId: string, patch: Partial<User>): void {
    const existing = this.userCache.get(userId);
    if (existing) {
      this.cacheUser({ ...existing, ...patch });
    }
    const current = this.currentUserSubject.value;
    if (current && current.id === userId) {
      const updated = { ...current, ...patch };
      this.cacheUser(updated);
      this.ngZone.run(() => this.currentUserSubject.next(updated));
    }
  }

  private async resolveOrCreateUserForAuth(
    authUser: FirebaseAuthUser,
  ): Promise<User | null> {
    if (this.authResolutionPromises.has(authUser.uid)) {
      return this.authResolutionPromises.get(authUser.uid)!;
    }

    const promise = (async () => {
      try {
        let user = await this.getUserByUid(authUser.uid);

        if (!user && authUser.email) {
          const normalized = this.normalizeEmail(authUser.email);
          user = await this.getUserByNormalizedEmail(normalized);
          if (!user) {
            user = await this.getUserByExactEmail(
              authUser.email.toLowerCase().trim(),
            );
          }
        }

        if (user) {
          const updates: Partial<User> = {};
          const isFirstAuthSignIn = !user.uid;
          if (user.uid !== authUser.uid) {
            updates.uid = authUser.uid;
          }
          const normalized = this.normalizeEmail(authUser.email || user.email);
          if (normalized && user.normalizedEmail !== normalized) {
            updates.normalizedEmail = normalized;
          }
          if (
            authUser.displayName &&
            user.name !== authUser.displayName &&
            (isFirstAuthSignIn ||
              !user.name ||
              user.name.toLowerCase() === user.email.toLowerCase())
          ) {
            updates.name = authUser.displayName;
          }

          if (Object.keys(updates).length > 0) {
            const userDocRef = doc(db, this.USERS_COL, user.id!);
            await updateDoc(userDocRef, updates);
            user = { ...user, ...updates };
          }
          this.cacheUser(user);
          user = await this.syncLocalRecentListsToAccount(user);
          user = await this.syncLocalSpoilerChoicesToAccount(user);

          if (user.lists?.length) {
            void this.backfillCreatorUidOnLists(user.lists, authUser.uid);
          }

          return user;
        }

        const email = (authUser.email || '').toLowerCase().trim();
        const localRecent = this.storageService.getRecentLists();
        const { pruned: initialRecentLists } =
          this.pruneRecentLists(localRecent);
        const localSpoilerChoices = this.storageService.getSpoilerChoices();
        const newUser: User = {
          uid: authUser.uid,
          email,
          normalizedEmail: this.normalizeEmail(email),
          name: authUser.displayName || email || 'User',
          lists: [],
          savedLists: [],
          recentLists: initialRecentLists,
          spoilerChoices: localSpoilerChoices,
        };
        const docRef = await addDoc(collection(db, this.USERS_COL), newUser);
        if (Object.keys(localRecent).length > 0) {
          this.storageService.clearRecentLists();
        }
        if (Object.keys(localSpoilerChoices).length > 0) {
          this.storageService.clearSpoilerChoices();
        }
        const createdUser = { ...newUser, id: docRef.id };
        this.cacheUser(createdUser);
        return createdUser;
      } finally {
        this.authResolutionPromises.delete(authUser.uid);
      }
    })();

    this.authResolutionPromises.set(authUser.uid, promise);
    return promise;
  }

  private async backfillCreatorUidOnLists(
    listIds: string[],
    creatorUid: string,
  ): Promise<void> {
    try {
      const lists = await this.getListsFromIds(listIds);
      const missing = lists.filter((l) => l.id && !l.creatorUid);
      await Promise.all(
        missing.map(async (l) => {
          await updateDoc(doc(db, this.LISTS_COL, l.id!), { creatorUid });
          this.cacheList({ ...l, creatorUid });
        }),
      );
    } catch (error) {
      console.error('Error backfilling creatorUid on lists:', error);
    }
  }

  private async getUserByUid(uid: string): Promise<User | null> {
    const q = query(
      collection(db, this.USERS_COL),
      where('uid', '==', uid),
    );
    const snapshot = await getDocs(q);
    if (!snapshot.empty) {
      const userDoc = snapshot.docs[0];
      const user = userDoc.data() as User;
      user.id = userDoc.id;
      this.cacheUser(user);
      return user;
    }
    return null;
  }

  private async getUserByNormalizedEmail(
    normalizedEmail: string,
  ): Promise<User | null> {
    const q = query(
      collection(db, this.USERS_COL),
      where('normalizedEmail', '==', normalizedEmail),
    );
    const snapshot = await getDocs(q);
    if (!snapshot.empty) {
      const userDoc = snapshot.docs[0];
      const user = userDoc.data() as User;
      user.id = userDoc.id;
      this.cacheUser(user);
      return user;
    }
    return null;
  }

  private async getUserByExactEmail(email: string): Promise<User | null> {
    const q = query(
      collection(db, this.USERS_COL),
      where('email', '==', email),
    );
    const snapshot = await getDocs(q);
    if (!snapshot.empty) {
      const userDoc = snapshot.docs[0];
      const user = userDoc.data() as User;
      user.id = userDoc.id;
      this.cacheUser(user);
      return user;
    }
    return null;
  }

  async getUserById(id: string): Promise<User | null> {
    const userDocRef = doc(db, this.USERS_COL, id);
    const userDoc = await getDoc(userDocRef);
    if (userDoc.exists()) {
      const user = userDoc.data() as User;
      user.id = userDoc.id;
      this.cacheUser(user);
      return user;
    }

    return null;
  }

  async addList(
    user: User,
    listName: string,
    type: ListType = 'gift',
    searchable: boolean = type === 'gift',
  ): Promise<void> {
    let newList: List = {
      name: listName,
      type,
      creatorID: user.id!,
      items: [],
      searchable,
      lastModified: new Date().toISOString(),
      ...(user.uid ? { creatorUid: user.uid } : {}),
    };
    const listsCol = collection(db, this.LISTS_COL);
    const docRef = await addDoc(listsCol, newList);
    const docId = docRef.id;

    // Update the user's lists array in the database
    const updatedLists = [...(user.lists ?? []), docId];
    const userDocRef = doc(db, this.USERS_COL, user.id!);
    await updateDoc(userDocRef, {
      lists: updatedLists,
    });
    user.lists = updatedLists;

    // Add a short URL for the new list
    const shortUrl = await this.createAndAddShortUrl({ ...newList, id: docId });
    newList.id = docId;
    newList.shortUrl = shortUrl;
    await this.updateListShortUrl(newList, shortUrl);
    this.cacheList(newList);
    this.patchCurrentUser(user.id!, { lists: updatedLists });
    await this.addRecentList(docId);
  }

  async updateListSearchable(
    listId: string,
    searchable: boolean,
  ): Promise<boolean> {
    try {
      const listDocRef = doc(db, this.LISTS_COL, listId);
      await updateDoc(listDocRef, { searchable });
      const cached = this.listCache.get(listId);
      if (cached) {
        this.cacheList({ ...cached, searchable });
      }
      return true;
    } catch (error) {
      console.error('Error updating list searchable setting:', error);
      return false;
    }
  }

  async saveList(list: List): Promise<boolean> {
    try {
      if (
        !list.creatorUid &&
        this.currentUser?.uid &&
        list.creatorID === this.currentUser.id
      ) {
        list.creatorUid = this.currentUser.uid;
      }
      const cached = list.id ? this.listCache.get(list.id) : undefined;
      if (
        cached?.lastAvailabilityCheckDate &&
        (!list.lastAvailabilityCheckDate ||
          cached.lastAvailabilityCheckDate > list.lastAvailabilityCheckDate)
      ) {
        list.lastAvailabilityCheckDate = cached.lastAvailabilityCheckDate;
      }
      const listDocRef = doc(db, this.LISTS_COL, list.id!);
      const lastModified = new Date().toISOString();
      const { id, ...listData } = list;
      await updateDoc(listDocRef, { ...listData, lastModified } as any);
      list.lastModified = lastModified;
      this.cacheList(list);
      return true;
    } catch (error) {
      console.error('Error saving list:', error);
      return false;
    }
  }

  async updateListItems(
    listId: string,
    items: Item[],
    updateLastModified: boolean = false,
  ): Promise<boolean> {
    try {
      const listDocRef = doc(db, this.LISTS_COL, listId);
      const lastModified = updateLastModified
        ? new Date().toISOString()
        : undefined;
      const payload = lastModified ? { items, lastModified } : { items };
      await updateDoc(listDocRef, payload);
      const cached = this.listCache.get(listId);
      if (cached) {
        this.cacheList({
          ...cached,
          items,
          ...(lastModified ? { lastModified } : {}),
        });
      }
      return true;
    } catch (error) {
      console.error('Error updating list items:', error);
      return false;
    }
  }

  async deleteList(user: User, list: List) {
    const updatedLists = user.lists?.filter((id) => id !== list.id) ?? [];
    const userDocRef = doc(db, this.USERS_COL, user.id!);
    if (list.id) {
      this.storageService.removeRecentList(list.id);
    }
    const hasRecentEntry = !!(list.id && user.recentLists?.[list.id]);
    if (hasRecentEntry && list.id) {
      const updatedRecent = { ...user.recentLists };
      delete updatedRecent[list.id];
      await updateDoc(
        userDocRef,
        'lists',
        updatedLists,
        new FieldPath('recentLists', list.id),
        deleteField(),
      );
      user.recentLists = updatedRecent;
      user.lists = updatedLists;
      this.patchCurrentUser(user.id!, {
        lists: updatedLists,
        recentLists: updatedRecent,
      });
    } else {
      await updateDoc(userDocRef, {
        lists: updatedLists,
      });
      user.lists = updatedLists;
      this.patchCurrentUser(user.id!, { lists: updatedLists });
    }

    // Delete references to this list in other users' savedLists arrays
    const usersCol = collection(db, this.USERS_COL);
    const q = query(usersCol, where('savedLists', 'array-contains', list.id));
    const querySnapshot = await getDocs(q);
    if (!querySnapshot.empty) {
      await Promise.all(
        querySnapshot.docs.map((document) => {
          const otherUser = document.data() as User;
          const otherUserDocRef = doc(db, this.USERS_COL, document.id);
          return updateDoc(otherUserDocRef, {
            savedLists:
              otherUser.savedLists?.filter((id) => id !== list.id) ?? [],
          });
        }),
      );
    }

    // Delete references to this list's short URL
    if (list.shortUrl) {
      const shortUrlDocRef = doc(db, this.SHORT_URLS_COL, list.shortUrl);
      await deleteDoc(shortUrlDocRef);
    }

    // Delete the list
    const listDocRef = doc(db, this.LISTS_COL, list.id!);
    await deleteDoc(listDocRef);
    if (list.id) {
      this.listCache.delete(list.id);
    }
  }

  private async updateListShortUrl(list: List, shortUrl: string) {
    const listDocRef = doc(db, this.LISTS_COL, list.id!);
    await updateDoc(listDocRef, {
      shortUrl: shortUrl,
    });
  }

  async getLists(user: User, saved: boolean): Promise<List[]> {
    const listIds = this.sortListIdsByLastOpened(
      saved ? user.savedLists : user.lists,
      user,
    );
    return this.getListsFromIds(listIds);
  }

  async getListsFromIds(listIds: string[]): Promise<List[]> {
    if (!listIds || listIds.length === 0) return [];

    const uniqueIds = [...new Set(listIds.filter(Boolean))];
    const snapshots = await Promise.all(
      uniqueIds.map((id) => getDoc(doc(db, this.LISTS_COL, id))),
    );

    const listMap = new Map<string, List>();
    for (const snap of snapshots) {
      if (snap.exists()) {
        const list = snap.data() as List;
        list.id = snap.id;
        this.cacheList(list);
        listMap.set(snap.id, list);
      }
    }

    return listIds
      .map((id) => listMap.get(id))
      .filter((list): list is List => list !== undefined);
  }

  async getUsersFromIds(userIds: string[]): Promise<User[]> {
    if (!userIds || userIds.length === 0) return [];

    const uniqueIds = [...new Set(userIds.filter(Boolean))];
    const snapshots = await Promise.all(
      uniqueIds.map((id) => getDoc(doc(db, this.USERS_COL, id))),
    );

    const users: User[] = [];
    for (const snap of snapshots) {
      if (snap.exists()) {
        const user = snap.data() as User;
        user.id = snap.id;
        this.cacheUser(user);
        users.push(user);
      }
    }
    return users;
  }

  async getListsWithCreators(
    listIds: string[],
  ): Promise<{ list: List; creator: User | null }[]> {
    const lists = await this.getListsFromIds(listIds);
    const creatorIds = [...new Set(lists.map((list) => list.creatorID))];
    const creators = await this.getUsersFromIds(creatorIds);
    const creatorsMap = new Map(creators.map((user) => [user.id, user]));

    const listsWithCreators = lists.map((list) => {
      return {
        list: list,
        creator: creatorsMap.get(list.creatorID) ?? null,
      };
    });

    return listsWithCreators;
  }

  async addToSavedLists(user: User, list: List): Promise<void> {
    const listId = list.id;
    if (
      !listId ||
      user.savedLists?.includes(listId) ||
      user.lists?.includes(listId)
    )
      return;
    const updatedSavedLists = [...(user.savedLists ?? []), listId];
    const viewedTimestamp =
      this.getListLastViewed(listId, user) ?? new Date().toISOString();
    const updatedSavedLastViewed = {
      ...(user.savedListLastViewed ?? {}),
      [listId]: viewedTimestamp,
    };
    const userDocRef = doc(db, this.USERS_COL, user.id!);
    await updateDoc(
      userDocRef,
      'savedLists',
      updatedSavedLists,
      new FieldPath('savedListLastViewed', listId),
      viewedTimestamp,
    );
    user.savedLists = updatedSavedLists;
    user.savedListLastViewed = updatedSavedLastViewed;
    this.patchCurrentUser(user.id!, {
      savedLists: updatedSavedLists,
      savedListLastViewed: updatedSavedLastViewed,
    });
  }

  async removeFromSavedLists(user: User, list: List): Promise<void> {
    const listId = list.id;
    if (!listId || !user.savedLists?.includes(listId)) return;
    const updatedSavedLists = user.savedLists.filter((id) => id !== listId);
    const userDocRef = doc(db, this.USERS_COL, user.id!);
    if (user.savedListLastViewed && listId in user.savedListLastViewed) {
      const updatedSavedLastViewed = { ...user.savedListLastViewed };
      delete updatedSavedLastViewed[listId];
      await updateDoc(
        userDocRef,
        'savedLists',
        updatedSavedLists,
        new FieldPath('savedListLastViewed', listId),
        deleteField(),
      );
      user.savedLists = updatedSavedLists;
      user.savedListLastViewed = updatedSavedLastViewed;
      this.patchCurrentUser(user.id!, {
        savedLists: updatedSavedLists,
        savedListLastViewed: updatedSavedLastViewed,
      });
    } else {
      await updateDoc(userDocRef, {
        savedLists: updatedSavedLists,
      });
      user.savedLists = updatedSavedLists;
      this.patchCurrentUser(user.id!, { savedLists: updatedSavedLists });
    }
  }

  getListLastViewed(listId: string, user?: User | null): string | null {
    if (!listId) return null;
    const activeUser = user !== undefined ? user : this.currentUser;
    const localTs = this.storageService.getRecentLists()[listId];
    const localValid =
      typeof localTs === 'string' && !Number.isNaN(Date.parse(localTs))
        ? localTs
        : null;

    if (!activeUser) {
      return localValid;
    }

    const candidates = [
      activeUser.recentLists?.[listId],
      activeUser.savedListLastViewed?.[listId],
      localValid,
    ];
    let bestTs: string | null = null;
    let bestMs = -1;
    for (const candidate of candidates) {
      if (typeof candidate !== 'string') continue;
      const ms = Date.parse(candidate);
      if (!Number.isNaN(ms) && ms > bestMs) {
        bestMs = ms;
        bestTs = candidate;
      }
    }
    return bestTs;
  }

  mergeSavedListLastViewed(
    savedLists: string[] | undefined,
    accountSavedLastViewed: { [id: string]: string } | undefined,
    incomingTimestamps: { [id: string]: string } | undefined,
  ): { merged: { [id: string]: string }; changed: boolean } {
    const savedSet = new Set(savedLists ?? []);
    const existing = accountSavedLastViewed ?? {};
    const merged: { [id: string]: string } = { ...existing };
    let changed = false;

    for (const [id, incomingTs] of Object.entries(incomingTimestamps ?? {})) {
      if (!savedSet.has(id) || typeof incomingTs !== 'string') continue;
      const incomingMs = Date.parse(incomingTs);
      if (Number.isNaN(incomingMs)) continue;
      const existingTs = merged[id];
      const existingMs =
        typeof existingTs === 'string' ? Date.parse(existingTs) : NaN;
      if (Number.isNaN(existingMs) || incomingMs > existingMs) {
        merged[id] = incomingTs;
        changed = true;
      }
    }

    return { merged, changed };
  }

  pruneRecentLists(recentLists: { [id: string]: string }): {
    pruned: { [id: string]: string };
    droppedIds: string[];
  } {
    const sortedIds = this.storageService.sortRecentListIds(recentLists);
    const keptIds = sortedIds.slice(0, this.MAX_RECENT_LISTS);
    const droppedIds = sortedIds.slice(this.MAX_RECENT_LISTS);
    const pruned: { [id: string]: string } = {};
    for (const id of keptIds) {
      pruned[id] = recentLists[id];
    }
    return { pruned, droppedIds };
  }

  mergeRecentLists(
    accountRecent: { [id: string]: string } | undefined,
    localRecent: { [id: string]: string } | undefined,
  ): { merged: { [id: string]: string }; changed: boolean } {
    const existing = accountRecent ?? {};
    const combined: { [id: string]: string } = { ...existing };

    for (const [id, localTs] of Object.entries(localRecent ?? {})) {
      const localTime = new Date(localTs).getTime() || 0;
      const existingTime =
        id in combined ? new Date(combined[id]).getTime() || 0 : -1;
      if (!(id in combined) || localTime > existingTime) {
        combined[id] = localTs;
      }
    }

    const { pruned: merged } = this.pruneRecentLists(combined);
    const existingKeys = Object.keys(existing);
    const mergedKeys = Object.keys(merged);
    const changed =
      existingKeys.length !== mergedKeys.length ||
      mergedKeys.some((id) => existing[id] !== merged[id]);

    return { merged, changed };
  }

  private enqueueRecentListsWrite(work: () => Promise<void>): Promise<void> {
    const next = this.pendingRecentListsWrite.catch(() => {}).then(work);
    this.pendingRecentListsWrite = next.catch(() => {});
    return next;
  }

  private async syncLocalRecentListsToAccount(user: User): Promise<User> {
    const localRecent = this.storageService.getRecentLists();
    if (!user.id || Object.keys(localRecent).length === 0) {
      return user;
    }

    const { merged: mergedRecent, changed: recentChanged } =
      this.mergeRecentLists(user.recentLists, localRecent);
    const { merged: mergedSavedLastViewed, changed: savedChanged } =
      this.mergeSavedListLastViewed(
        user.savedLists,
        user.savedListLastViewed,
        localRecent,
      );

    try {
      if (recentChanged || savedChanged) {
        const userDocRef = doc(db, this.USERS_COL, user.id);
        const updates: Partial<User> = {};
        if (recentChanged) {
          updates.recentLists = mergedRecent;
        }
        if (savedChanged) {
          updates.savedListLastViewed = mergedSavedLastViewed;
        }
        await updateDoc(userDocRef, updates);
      }
      this.storageService.clearRecentLists();
      const updatedUser =
        recentChanged || savedChanged
          ? {
              ...user,
              ...(recentChanged ? { recentLists: mergedRecent } : {}),
              ...(savedChanged
                ? { savedListLastViewed: mergedSavedLastViewed }
                : {}),
            }
          : user;
      this.cacheUser(updatedUser);
      return updatedUser;
    } catch (error) {
      console.error('Error syncing local recent lists to account:', error);
      return user;
    }
  }

  sortListIdsByLastOpened(
    listIds: string[] | undefined,
    user?: User | null,
  ): string[] {
    if (!listIds?.length) return [];
    const activeUser = user !== undefined ? user : this.currentUser;
    const recentOrder = this.getSortedRecentListIds(activeUser);
    if (!recentOrder.length) return [...listIds];

    const rankById = new Map<string, number>();
    recentOrder.forEach((id, index) => rankById.set(id, index));

    return [...listIds].sort((a, b) => {
      const rankA = rankById.get(a);
      const rankB = rankById.get(b);
      if (rankA !== undefined && rankB !== undefined) {
        return rankA - rankB;
      }
      if (rankA !== undefined) return -1;
      if (rankB !== undefined) return 1;
      return 0;
    });
  }

  getSortedRecentListIds(user?: User | null): string[] {
    const activeUser = user !== undefined ? user : this.currentUser;
    if (!activeUser) {
      return this.storageService.getSortedRecentListIds();
    }
    const localRecent = this.storageService.getRecentLists();
    const source =
      Object.keys(localRecent).length > 0
        ? this.mergeRecentLists(activeUser.recentLists, localRecent).merged
        : (activeUser.recentLists ?? {});
    return this.storageService.sortRecentListIds(source);
  }

  async addRecentList(listId: string): Promise<void> {
    if (!listId) return;
    const user = this.currentUser;
    if (!user?.id) {
      this.storageService.addRecentList(listId);
      return;
    }

    const timestamp = new Date().toISOString();
    const nextMap = { ...(user.recentLists ?? {}), [listId]: timestamp };
    const { pruned, droppedIds } = this.pruneRecentLists(nextMap);

    const savedIds = new Set(user.savedLists ?? []);
    const nextSavedLastViewed = { ...(user.savedListLastViewed ?? {}) };
    const savedFieldUpdates: [string, string][] = [];

    if (savedIds.has(listId)) {
      nextSavedLastViewed[listId] = timestamp;
      savedFieldUpdates.push([listId, timestamp]);
    }
    for (const droppedId of droppedIds) {
      if (!savedIds.has(droppedId)) continue;
      const droppedTs = nextMap[droppedId];
      const droppedMs =
        typeof droppedTs === 'string' ? Date.parse(droppedTs) : NaN;
      if (Number.isNaN(droppedMs)) continue;
      const existingTs = nextSavedLastViewed[droppedId];
      const existingMs =
        typeof existingTs === 'string' ? Date.parse(existingTs) : NaN;
      if (Number.isNaN(existingMs) || droppedMs > existingMs) {
        nextSavedLastViewed[droppedId] = droppedTs;
        savedFieldUpdates.push([droppedId, droppedTs]);
      }
    }

    this.patchCurrentUser(user.id, {
      recentLists: pruned,
      ...(savedFieldUpdates.length > 0
        ? { savedListLastViewed: nextSavedLastViewed }
        : {}),
    });

    await this.enqueueRecentListsWrite(async () => {
      try {
        const userDocRef = doc(db, this.USERS_COL, user.id!);
        const extraArgs: unknown[] = [];
        for (const droppedId of droppedIds) {
          extraArgs.push(new FieldPath('recentLists', droppedId), deleteField());
        }
        for (const [savedId, savedTs] of savedFieldUpdates) {
          extraArgs.push(
            new FieldPath('savedListLastViewed', savedId),
            savedTs,
          );
        }
        await updateDoc(
          userDocRef,
          new FieldPath('recentLists', listId),
          timestamp,
          ...extraArgs,
        );
      } catch (error) {
        console.error('Error saving recent list to account:', error);
      }
    });
  }

  async removeRecentList(listId: string): Promise<void> {
    return this.removeRecentLists([listId]);
  }

  async removeRecentLists(listIds: string[]): Promise<void> {
    const uniqueIds = [...new Set(listIds.filter(Boolean))];
    if (!uniqueIds.length) return;

    for (const id of uniqueIds) {
      this.storageService.removeRecentList(id);
    }

    const user = this.currentUser;
    if (!user?.id || !user.recentLists) return;

    const idsToDelete = uniqueIds.filter((id) => id in user.recentLists!);
    if (!idsToDelete.length) return;

    const savedIds = new Set(user.savedLists ?? []);
    const nextSavedLastViewed = { ...(user.savedListLastViewed ?? {}) };
    const savedFieldUpdates: [string, string][] = [];

    const updated = { ...user.recentLists };
    for (const id of idsToDelete) {
      if (savedIds.has(id)) {
        const ts = updated[id];
        const tsMs = typeof ts === 'string' ? Date.parse(ts) : NaN;
        if (!Number.isNaN(tsMs)) {
          const existingTs = nextSavedLastViewed[id];
          const existingMs =
            typeof existingTs === 'string' ? Date.parse(existingTs) : NaN;
          if (Number.isNaN(existingMs) || tsMs > existingMs) {
            nextSavedLastViewed[id] = ts;
            savedFieldUpdates.push([id, ts]);
          }
        }
      }
      delete updated[id];
    }
    this.patchCurrentUser(user.id, {
      recentLists: updated,
      ...(savedFieldUpdates.length > 0
        ? { savedListLastViewed: nextSavedLastViewed }
        : {}),
    });

    await this.enqueueRecentListsWrite(async () => {
      try {
        const userDocRef = doc(db, this.USERS_COL, user.id!);
        const [firstId, ...restIds] = idsToDelete;
        const extraArgs: unknown[] = [];
        for (const id of restIds) {
          extraArgs.push(new FieldPath('recentLists', id), deleteField());
        }
        for (const [savedId, savedTs] of savedFieldUpdates) {
          extraArgs.push(
            new FieldPath('savedListLastViewed', savedId),
            savedTs,
          );
        }
        await updateDoc(
          userDocRef,
          new FieldPath('recentLists', firstId),
          deleteField(),
          ...extraArgs,
        );
      } catch (error) {
        console.error('Error removing recent list(s) from account:', error);
      }
    });
  }

  mergeSpoilerChoices(
    accountChoices: { [id: string]: boolean } | undefined,
    localChoices: { [id: string]: boolean } | undefined,
  ): { merged: { [id: string]: boolean }; changed: boolean } {
    const existing = accountChoices ?? {};
    const merged: { [id: string]: boolean } = { ...existing };
    let changed = false;

    for (const [id, choice] of Object.entries(localChoices ?? {})) {
      if (typeof choice === 'boolean' && !(id in merged)) {
        merged[id] = choice;
        changed = true;
      }
    }

    return { merged, changed };
  }

  private enqueueSpoilerChoicesWrite(
    work: () => Promise<void>,
  ): Promise<void> {
    const next = this.pendingSpoilerChoicesWrite.catch(() => {}).then(work);
    this.pendingSpoilerChoicesWrite = next.catch(() => {});
    return next;
  }

  private async syncLocalSpoilerChoicesToAccount(user: User): Promise<User> {
    const localChoices = this.storageService.getSpoilerChoices();
    if (!user.id || Object.keys(localChoices).length === 0) {
      return user;
    }

    const { merged, changed } = this.mergeSpoilerChoices(
      user.spoilerChoices,
      localChoices,
    );

    try {
      if (changed) {
        const userDocRef = doc(db, this.USERS_COL, user.id);
        await updateDoc(userDocRef, { spoilerChoices: merged });
      }
      this.storageService.clearSpoilerChoices();
      const updatedUser = changed ? { ...user, spoilerChoices: merged } : user;
      this.cacheUser(updatedUser);
      return updatedUser;
    } catch (error) {
      console.error('Error syncing local spoiler choices to account:', error);
      return user;
    }
  }

  getSpoilerChoice(listId: string, user?: User | null): boolean | undefined {
    if (!listId) return undefined;
    const activeUser = user !== undefined ? user : this.currentUser;
    if (!activeUser) {
      return this.storageService.getSpoilerChoice(listId);
    }
    if (
      activeUser.spoilerChoices &&
      typeof activeUser.spoilerChoices[listId] === 'boolean'
    ) {
      return activeUser.spoilerChoices[listId];
    }
    return this.storageService.getSpoilerChoice(listId);
  }

  hasSpoilerChoice(listId: string, user?: User | null): boolean {
    return this.getSpoilerChoice(listId, user) !== undefined;
  }

  async setSpoilerChoice(listId: string, choice: boolean): Promise<void> {
    if (!listId) return;
    const user = this.currentUser;
    if (!user?.id) {
      this.storageService.setSpoilerChoice(listId, choice);
      return;
    }

    const updated = { ...(user.spoilerChoices ?? {}), [listId]: choice };
    this.patchCurrentUser(user.id, { spoilerChoices: updated });

    await this.enqueueSpoilerChoicesWrite(async () => {
      try {
        const userDocRef = doc(db, this.USERS_COL, user.id!);
        await updateDoc(
          userDocRef,
          new FieldPath('spoilerChoices', listId),
          choice,
        );
      } catch (error) {
        console.error('Error saving spoiler choice to account:', error);
      }
    });
  }

  async removeSpoilerChoice(listId: string): Promise<void> {
    if (!listId) return;
    this.storageService.removeSpoilerChoice(listId);

    const user = this.currentUser;
    if (!user?.id || !user.spoilerChoices || !(listId in user.spoilerChoices)) {
      return;
    }

    const updated = { ...user.spoilerChoices };
    delete updated[listId];
    this.patchCurrentUser(user.id, { spoilerChoices: updated });

    await this.enqueueSpoilerChoicesWrite(async () => {
      try {
        const userDocRef = doc(db, this.USERS_COL, user.id!);
        await updateDoc(
          userDocRef,
          new FieldPath('spoilerChoices', listId),
          deleteField(),
        );
      } catch (error) {
        console.error('Error removing spoiler choice from account:', error);
      }
    });
  }

  getLocalDateKey(date: Date = new Date()): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  getLastAvailabilityCheckDate(
    listOrId: string | List | null | undefined,
  ): string | null {
    const list =
      typeof listOrId === 'string' ? this.listCache.get(listOrId) : listOrId;
    const value = list?.lastAvailabilityCheckDate;
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return value;
    }
    return null;
  }

  canCheckAvailability(
    listOrId: string | List | null | undefined,
    now: Date = new Date(),
  ): boolean {
    return (
      this.getLastAvailabilityCheckDate(listOrId) !== this.getLocalDateKey(now)
    );
  }

  async recordAvailabilityCheck(
    listId: string,
    date: Date = new Date(),
  ): Promise<void> {
    const dateKey = this.getLocalDateKey(date);
    const listDocRef = doc(db, this.LISTS_COL, listId);
    await updateDoc(listDocRef, { lastAvailabilityCheckDate: dateKey });
    const cached = this.listCache.get(listId);
    if (cached) {
      this.cacheList({ ...cached, lastAvailabilityCheckDate: dateKey });
    }
  }

  async getList(listId: string): Promise<List | null> {
    const listDocRef = doc(db, this.LISTS_COL, listId);
    const listDoc = await getDoc(listDocRef);
    if (listDoc.exists()) {
      const list = listDoc.data() as List;
      list.id = listDoc.id;
      this.cacheList(list);
      return list;
    }

    return null;
  }

  async changeName(id: string, name: string) {
    const userDocRef = doc(db, this.USERS_COL, id);
    await updateDoc(userDocRef, {
      name: name,
    });
    this.patchCurrentUser(id, { name });
  }

  async checkShortUrl(shortUrl: string): Promise<string | null> {
    const shortUrlDocRef = doc(db, this.SHORT_URLS_COL, shortUrl);
    const shortUrlDoc = await getDoc(shortUrlDocRef);
    if (shortUrlDoc.exists()) {
      const longUrl = shortUrlDoc.data()['listId'];
      return longUrl;
    }
    return null;
  }

  async createAndAddShortUrl(list: List): Promise<string> {
    if (list.shortUrl) return list.shortUrl;

    const listId = list.id!;
    let shortUrl = '';
    while (true) {
      shortUrl = Math.random().toString(36).substring(2, 5);
      const shortUrlDocRef = doc(db, this.SHORT_URLS_COL, shortUrl);
      const shortUrlDoc = await getDoc(shortUrlDocRef);
      if (!shortUrlDoc.exists()) break; // Unique short URL found
    }
    await setDoc(doc(db, this.SHORT_URLS_COL, shortUrl), { listId: listId });
    await this.updateListShortUrl({ id: listId } as List, shortUrl);
    list.shortUrl = shortUrl;
    const cached = this.listCache.get(listId);
    if (cached) {
      this.cacheList({ ...cached, shortUrl });
    } else if (list.creatorID && list.name) {
      this.cacheList({ ...list, id: listId, shortUrl });
    }
    return shortUrl;
  }

  // Firebase Functions
  async getSuggestions(list: List) {
    const getSuggestions = httpsCallable(functions, 'getSuggestions');

    return getSuggestions({ list: list })
      .then((result: any) => {
        return JSON.parse(
          result.data.response.candidates[0].content.parts[0].text,
        );
      })
      .catch((error) => {
        var code = error.code;
        var message = error.message;
        var details = error.details;
        console.log(
          `Error Code: ${code}\nMessage: ${message}\nDetails: ${details}`,
        );
      });
  }

  async getAmazonLinks(
    url: string,
  ): Promise<{ keepaUrl: string; affiliateUrl: string }> {
    const getAmazonLinks = httpsCallable(functions, 'getAmazonLinks');

    return getAmazonLinks({ url: url })
      .then((result: any) => {
        return result.data;
      })
      .catch((error) => {
        var code = error.code;
        var message = error.message;
        var details = error.details;
        console.log(
          `Error Code: ${code}\nMessage: ${message}\nDetails: ${details}`,
        );
      });
  }

  async searchListsByEmail(email: string): Promise<SearchableListResult[]> {
    const searchFn = httpsCallable<
      { email: string },
      { lists: SearchableListResult[] }
    >(functions, 'searchListsByEmail');

    const result = await searchFn({ email: email.trim() });
    return result.data?.lists ?? [];
  }

  // Helper Functions

  /**
   * Determines if a given URL is an Amazon URL.
   * This is a basic filter to reduce unnecessary cloud calls
   * for non-Amazon URLs.
   * @param url - The URL to evaluate.
   * @returns True if the URL is an Amazon URL, false otherwise.
   */
  isAmazonUrl(url: string): boolean {
    if (!url) return false;
    return ['amazon', 'amzn.to', 'a.co'].some((domain) => url.includes(domain));
  }
}
