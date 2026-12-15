import {
  ChangeDetectorRef,
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  TemplateRef,
  ViewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { combineLatest, firstValueFrom, Subscription } from 'rxjs';
import { List } from 'src/models/list';
import { Item } from 'src/models/item';
import { User } from 'src/models/user';
import { FirebaseService } from 'src/services/firebase.service';
import { StorageService, ThemePreference } from 'src/services/storage.service';
import { AddListComponent } from './add-list/add-list.component';
import { ChangeNameComponent } from './change-name/change-name.component';
import { FindListComponent } from './find-list/find-list.component';
import { GiftSwapComponent } from './gift-swap/gift-swap.component';
import { ConfirmDialogComponent } from '../shared/confirm-dialog/confirm-dialog.component';
import { RecentListsModalComponent } from '../list/item/recent-lists-modal/recent-lists-modal.component';
import { RecentListsModalFunctionality } from '../list/item/recent-lists-modal/recent-lists-modal-functionality.enum';
import { countItemsAddedSince } from 'src/utils/list-updates';

type HomeTab = 'my' | 'saved' | 'recent';

@Component({
  selector: 'app-home',
  templateUrl: './home.component.html',
  styleUrls: ['./home.component.css'],
  standalone: false,
})
export class HomeComponent implements OnInit, OnDestroy {
  private columnsContainerEl?: ElementRef<HTMLElement>;
  @ViewChild('columnsContainer')
  set columnsContainer(el: ElementRef<HTMLElement> | undefined) {
    this.columnsContainerEl = el;
    if (el && this.needsInitialTabScroll) {
      this.needsInitialTabScroll = false;
      this.scrollToActiveTabInstant(el.nativeElement);
    }
  }
  get columnsContainer(): ElementRef<HTMLElement> | undefined {
    return this.columnsContainerEl;
  }
  @ViewChild('helpDialog') helpDialog?: TemplateRef<unknown>;

  theme: string = '';
  themePreference: ThemePreference = 'auto';
  readonly themeOptions: {
    value: ThemePreference;
    label: string;
    icon: string;
  }[] = [
    { value: 'auto', label: 'Auto (Seasonal)', icon: 'fa-calendar-days' },
    { value: 'default', label: 'Default', icon: 'fa-sun' },
    { value: 'fall', label: 'Fall', icon: 'fa-leaf' },
    { value: 'christmas', label: 'Christmas', icon: 'fa-snowflake' },
  ];
  activeTab: HomeTab = 'my';
  tabProgress: number = 0;
  myLists: List[] = [];
  savedListItems: { list: List; creator: User | null }[] = [];
  recentListItems: { list: List; creator: User | null }[] = [];
  newItemCounts: Record<string, number> = {};
  savedNewItemsCount: number = 0;
  recentNewItemsCount: number = 0;
  loading: boolean = false;
  userListsLoading: boolean = false;
  currentUser: User | null = null;
  authReady: boolean = false;
  signingIn: boolean = false;
  tabAnimating: boolean = false;
  private tabManuallySelected: boolean = false;
  private needsInitialTabScroll: boolean = false;
  private hasLoadedUserState: boolean = false;
  private recentListsLoadSeq: number = 0;
  private scrollAnimationTimeout: ReturnType<typeof setTimeout> | null = null;
  private readonly HOME_TAB_STORAGE_KEY = 'swishlist_home_tab';
  private readonly tabOrder: HomeTab[] = ['my', 'saved', 'recent'];
  private subscriptions: Subscription[] = [];

  constructor(
    private router: Router,
    private firebase: FirebaseService,
    private snackbar: MatSnackBar,
    private dialog: MatDialog,
    private cdr: ChangeDetectorRef,
    private storageService: StorageService,
  ) {}

  async ngOnInit() {
    this.themePreference = this.storageService.getThemePreference();
    this.theme = this.resolveTheme(this.themePreference);
    this.applyDocumentTheme(this.theme);

    const savedTab = this.loadSavedTab();
    if (savedTab) {
      this.activeTab = savedTab;
      this.tabProgress = this.tabOrder.indexOf(savedTab);
      this.tabManuallySelected = true;
      this.needsInitialTabScroll = savedTab !== 'my';
    }

    this.subscriptions.push(
      this.firebase.authReady$.subscribe((ready) => {
        this.authReady = ready;
        this.cdr.detectChanges();
      }),
      combineLatest([
        this.firebase.authReady$,
        this.firebase.currentUser$,
      ]).subscribe(([ready, user]) => {
        if (!ready) {
          return;
        }
        const prevUser = this.currentUser;
        const wasSignedOut = !prevUser;
        this.currentUser = user;
        if (user && wasSignedOut && !this.tabManuallySelected) {
          this.activeTab = 'my';
          this.tabProgress = 0;
        }
        const userListsChanged =
          !this.hasLoadedUserState ||
          prevUser?.id !== user?.id ||
          prevUser?.name !== user?.name ||
          prevUser?.lists !== user?.lists ||
          prevUser?.savedLists !== user?.savedLists;
        if (userListsChanged) {
          this.loadUserLists(user);
        } else if (
          user &&
          (prevUser?.recentLists !== user.recentLists ||
            prevUser?.savedListLastViewed !== user.savedListLastViewed)
        ) {
          this.reorderLoadedUserLists(user);
        }
        if (
          !this.hasLoadedUserState ||
          prevUser?.id !== user?.id ||
          prevUser?.recentLists !== user?.recentLists
        ) {
          this.loadRecentLists();
        }
        this.hasLoadedUserState = true;
      }),
    );

    if (this.firebase.currentUser) {
      void this.firebase
        .refreshCurrentUser()
        .catch((error) =>
          console.error('Error refreshing current user:', error),
        );
    }

    const sharedItem: Item | undefined = history.state?.sharedItem;
    if (sharedItem) {
      const { sharedItem: _sharedItem, ...restState } = history.state || {};
      history.replaceState(restState, '');
      this.dialog.open(RecentListsModalComponent, {
        data: {
          item: sharedItem,
          functionality: RecentListsModalFunctionality.AddItemToList,
        },
        width: '600px',
      });
    }
  }

  ngOnDestroy() {
    this.applyDocumentTheme('');
    this.cancelScrollAnimation();
    this.subscriptions.forEach((sub) => sub.unsubscribe());
  }

  resolveTheme(preference: ThemePreference, date: Date = new Date()): string {
    if (preference === 'auto') {
      const month = date.getMonth() + 1;
      return month === 12 ? 'christmas' : month === 11 ? 'fall' : '';
    }
    return preference === 'default' ? '' : preference;
  }

  selectTheme(preference: ThemePreference) {
    this.themePreference = preference;
    this.storageService.setThemePreference(preference);
    this.theme = this.resolveTheme(preference);
    this.applyDocumentTheme(this.theme);
  }

  private applyDocumentTheme(theme: string) {
    const classes = ['christmas-theme', 'fall-theme'];
    document.documentElement.classList.remove(...classes);
    document.body.classList.remove(...classes);

    let meta = document.querySelector('meta[name="theme-color"]');
    if (theme === 'christmas' || theme === 'fall') {
      const cls = `${theme}-theme`;
      document.documentElement.classList.add(cls);
      document.body.classList.add(cls);
      if (!meta) {
        meta = document.createElement('meta');
        meta.setAttribute('name', 'theme-color');
        document.head.appendChild(meta);
      }
      meta.setAttribute(
        'content',
        getComputedStyle(document.documentElement)
          .getPropertyValue('--theme-bg')
          .trim() || (theme === 'christmas' ? '#180036' : '#2e1a0f'),
      );
    } else if (meta) {
      meta.remove();
    }
  }

  cancelScrollAnimation() {
    if (this.scrollAnimationTimeout === null && !this.tabAnimating) {
      return;
    }
    if (this.scrollAnimationTimeout !== null) {
      clearTimeout(this.scrollAnimationTimeout);
      this.scrollAnimationTimeout = null;
    }
    this.tabAnimating = false;
    const container = this.columnsContainer?.nativeElement;
    if (container) {
      const columns = Array.from(container.children) as HTMLElement[];
      for (const col of columns) {
        col.style.transition = '';
        col.style.transform = '';
      }
      container.style.scrollSnapType = '';
    }
  }

  private loadSavedTab(): HomeTab | null {
    try {
      const value = sessionStorage.getItem(this.HOME_TAB_STORAGE_KEY);
      if (value === 'my' || value === 'saved' || value === 'recent') {
        return value;
      }
    } catch {
      // Ignore storage access errors
    }
    return null;
  }

  private saveActiveTab(tab: HomeTab): void {
    try {
      sessionStorage.setItem(this.HOME_TAB_STORAGE_KEY, tab);
    } catch {
      // Ignore storage access errors
    }
  }

  private clearSavedTab(): void {
    try {
      sessionStorage.removeItem(this.HOME_TAB_STORAGE_KEY);
    } catch {
      // Ignore storage access errors
    }
  }

  private scrollToActiveTabInstant(container: HTMLElement): void {
    const index = this.tabOrder.indexOf(this.activeTab);
    this.tabProgress = index;
    this.tabAnimating = true;

    requestAnimationFrame(() => {
      try {
        if (container.scrollWidth > container.clientWidth) {
          const columns = Array.from(container.children) as HTMLElement[];
          const column = columns[index];
          if (column) {
            container.style.scrollSnapType = 'none';
            container.scrollLeft = column.offsetLeft;
            void container.offsetWidth;
            container.style.scrollSnapType = '';
          }
        }
      } finally {
        this.tabAnimating = false;
        this.cdr.detectChanges();
      }
    });
  }

  setActiveTab(tab: HomeTab) {
    this.tabManuallySelected = true;
    this.needsInitialTabScroll = false;
    this.activeTab = tab;
    this.saveActiveTab(tab);

    const index = this.tabOrder.indexOf(tab);
    const container = this.columnsContainer?.nativeElement;
    if (!container || container.scrollWidth <= container.clientWidth) {
      this.tabProgress = index;
      return;
    }

    const columns = Array.from(container.children) as HTMLElement[];
    const column = columns[index];
    if (!column) return;

    const currentOffset = columns[0]
      ? new DOMMatrixReadOnly(getComputedStyle(columns[0]).transform).m41
      : 0;
    const startLeft = container.scrollLeft - currentOffset;
    const targetLeft = column.offsetLeft;
    const delta = targetLeft - startLeft;

    if (this.scrollAnimationTimeout !== null) {
      clearTimeout(this.scrollAnimationTimeout);
      this.scrollAnimationTimeout = null;
    }

    if (Math.abs(delta) < 1) {
      this.cancelScrollAnimation();
      this.tabProgress = index;
      return;
    }

    this.tabAnimating = true;
    this.tabProgress = index;

    container.style.scrollSnapType = 'none';
    container.scrollLeft = targetLeft;

    for (const col of columns) {
      col.style.transition = 'none';
      col.style.transform = `translate3d(${delta}px, 0, 0)`;
    }

    void container.offsetWidth;

    const transitionValue = 'transform 250ms cubic-bezier(0.22, 1, 0.36, 1)';
    for (const col of columns) {
      col.style.transition = transitionValue;
      col.style.transform = 'translate3d(0, 0, 0)';
    }

    this.scrollAnimationTimeout = setTimeout(() => {
      for (const col of columns) {
        col.style.transition = '';
        col.style.transform = '';
      }
      container.style.scrollSnapType = '';
      this.tabAnimating = false;
      this.scrollAnimationTimeout = null;
    }, 255);
  }

  onColumnsScroll(event: Event) {
    if (this.tabAnimating) {
      return;
    }

    const container = event.target as HTMLElement;
    if (
      !container ||
      !container.clientWidth ||
      container.scrollWidth <= container.clientWidth
    ) {
      return;
    }

    const step = container.clientWidth + 16;
    const rawProgress = container.scrollLeft / step;
    this.tabProgress = Math.min(
      this.tabOrder.length - 1,
      Math.max(0, rawProgress),
    );

    const index = Math.round(this.tabProgress);
    const tab = this.tabOrder[index];
    if (tab && tab !== this.activeTab) {
      this.tabManuallySelected = true;
      this.activeTab = tab;
      this.saveActiveTab(tab);
    }
  }

  openHelp() {
    if (!this.helpDialog) return;
    this.dialog.open(this.helpDialog, {
      width: '440px',
      maxWidth: '92vw',
    });
  }

  openFindList() {
    this.dialog.open(FindListComponent, {
      width: '440px',
      maxWidth: '92vw',
    });
  }

  openGiftSwap() {
    this.dialog.open(GiftSwapComponent, {
      data: { theme: this.theme },
      width: '440px',
      maxWidth: '92vw',
    });
  }

  isGiftList(list: List): boolean {
    return (list.type ?? 'gift') === 'gift';
  }

  getNewItemCount(list: List): number {
    return list.id ? (this.newItemCounts[list.id] ?? 0) : 0;
  }

  formatTabBadge(count: number): string {
    return count > 99 ? '99+' : String(count);
  }

  private updateNewItemCounts() {
    const counts: Record<string, number> = {};
    let savedTotal = 0;
    let recentTotal = 0;

    for (const { list } of this.savedListItems) {
      if (!list.id || this.isOwnList(list)) continue;
      const lastViewed = this.firebase.getListLastViewed(
        list.id,
        this.currentUser,
      );
      const count = countItemsAddedSince(list.items, lastViewed);
      counts[list.id] = count;
      savedTotal += count;
    }

    for (const { list } of this.visibleRecentListItems) {
      if (!list.id || this.isOwnList(list)) continue;
      let count = counts[list.id];
      if (count === undefined) {
        const lastViewed = this.firebase.getListLastViewed(
          list.id,
          this.currentUser,
        );
        count = countItemsAddedSince(list.items, lastViewed);
        counts[list.id] = count;
      }
      recentTotal += count;
    }

    this.newItemCounts = counts;
    this.savedNewItemsCount = savedTotal;
    this.recentNewItemsCount = recentTotal;
  }

  private async loadUserLists(user: User | null) {
    if (!user) {
      this.myLists = [];
      this.savedListItems = [];
      this.updateNewItemCounts();
      this.userListsLoading = false;
      this.cdr.detectChanges();
      return;
    }

    const savedListIds = this.firebase.sortListIdsByLastOpened(
      user.savedLists,
      user,
    );
    const cachedMyLists = this.firebase.getCachedLists(user, false);
    const cachedSavedLists =
      this.firebase.getCachedListsWithCreators(savedListIds);

    if (cachedMyLists && cachedSavedLists) {
      this.myLists = cachedMyLists;
      this.savedListItems = cachedSavedLists;
      this.updateNewItemCounts();
      this.userListsLoading = false;
      this.cdr.detectChanges();
    } else {
      this.userListsLoading = true;
      this.cdr.detectChanges();
    }

    try {
      const [lists, savedListsData] = await Promise.all([
        user.lists?.length
          ? this.firebase.getLists(user, false)
          : Promise.resolve([]),
        savedListIds.length
          ? this.firebase.getListsWithCreators(savedListIds)
          : Promise.resolve([]),
      ]);
      this.myLists = lists;
      this.savedListItems = savedListsData;
      this.updateNewItemCounts();
    } catch (error) {
      console.error('Error loading user lists:', error);
    } finally {
      this.userListsLoading = false;
      this.cdr.detectChanges();
    }
  }

  private reorderLoadedUserLists(user: User) {
    if (this.myLists.length > 1) {
      const myOrder = this.firebase.sortListIdsByLastOpened(user.lists, user);
      const myRank = new Map(myOrder.map((id, i) => [id, i]));
      this.myLists = [...this.myLists].sort(
        (a, b) =>
          (myRank.get(a.id ?? '') ?? Number.MAX_SAFE_INTEGER) -
          (myRank.get(b.id ?? '') ?? Number.MAX_SAFE_INTEGER),
      );
    }
    if (this.savedListItems.length > 1) {
      const savedOrder = this.firebase.sortListIdsByLastOpened(
        user.savedLists,
        user,
      );
      const savedRank = new Map(savedOrder.map((id, i) => [id, i]));
      this.savedListItems = [...this.savedListItems].sort(
        (a, b) =>
          (savedRank.get(a.list.id ?? '') ?? Number.MAX_SAFE_INTEGER) -
          (savedRank.get(b.list.id ?? '') ?? Number.MAX_SAFE_INTEGER),
      );
    }
    this.updateNewItemCounts();
    this.cdr.detectChanges();
  }

  get visibleRecentListItems(): { list: List; creator: User | null }[] {
    if (!this.currentUser) {
      return this.recentListItems;
    }
    return this.recentListItems.filter((item) => !this.isOwnList(item.list));
  }

  private isOwnList(list: List): boolean {
    if (!this.currentUser) {
      return false;
    }
    if (this.currentUser.id && list.creatorID === this.currentUser.id) {
      return true;
    }
    if (this.currentUser.uid && list.creatorUid === this.currentUser.uid) {
      return true;
    }
    return !!(list.id && this.currentUser.lists?.includes(list.id));
  }

  private async loadRecentLists() {
    const seq = ++this.recentListsLoadSeq;
    const ownedIds = new Set(this.currentUser?.lists ?? []);
    const sortedIds = this.firebase
      .getSortedRecentListIds(this.currentUser)
      .filter((id) => !ownedIds.has(id));
    if (!sortedIds.length) {
      this.recentListItems = [];
      this.updateNewItemCounts();
      this.loading = false;
      this.cdr.detectChanges();
      return;
    }

    const topIds = sortedIds.slice(0, 10);
    const cachedRecent = this.firebase.getCachedListsWithCreators(topIds);
    if (cachedRecent) {
      this.recentListItems = cachedRecent;
      this.updateNewItemCounts();
      this.loading = false;
      this.cdr.detectChanges();
    } else {
      this.loading = true;
      this.cdr.detectChanges();
    }

    try {
      const items = await this.firebase.getListsWithCreators(topIds);
      if (seq !== this.recentListsLoadSeq) {
        return;
      }
      this.recentListItems = items;
      this.updateNewItemCounts();
      const foundIds = new Set(items.map((item) => item.list.id));
      const missingIds = topIds.filter((id) => !foundIds.has(id));
      if (missingIds.length) {
        void this.firebase.removeRecentLists(missingIds);
      }
    } catch (error) {
      console.error('Error loading recent lists:', error);
    } finally {
      if (seq === this.recentListsLoadSeq) {
        this.loading = false;
        this.cdr.detectChanges();
      }
    }
  }

  navigateToList(list: List, user: User | null) {
    this.router.navigate(['/list', list.id], {
      state: { list: list, user: user },
    });
  }

  async signIn() {
    if (this.signingIn) return;
    this.signingIn = true;
    try {
      const user = await this.firebase.signInWithGoogle();
      if (user) {
        this.activeTab = 'my';
        this.tabProgress = 0;
        this.saveActiveTab('my');
      }
    } catch (error) {
      console.error('Google sign-in failed:', error);
      this.snackbar.open(
        'Sign in cancelled or failed. Please try again.',
        'Close',
        { duration: 3000 },
      );
    } finally {
      this.signingIn = false;
    }
  }

  async signOut() {
    this.activeTab = 'my';
    this.tabProgress = 0;
    this.tabManuallySelected = false;
    this.needsInitialTabScroll = false;
    this.clearSavedTab();
    await this.firebase.signOutUser();
  }

  private async confirmAction(
    title: string,
    message: string,
    icon: string,
    confirmLabel: string,
    confirmColor: 'primary' | 'warn' = 'primary',
  ): Promise<boolean> {
    const dialogRef = this.dialog.open(ConfirmDialogComponent, {
      data: { title, message, icon, confirmLabel, confirmColor },
      width: '400px',
      maxWidth: '92vw',
    });
    return !!(await firstValueFrom(dialogRef.afterClosed()));
  }

  addList(): void {
    if (!this.currentUser) return;
    const dialogRef = this.dialog.open(AddListComponent, {
      data: {
        user: this.currentUser,
      },
      width: '440px',
      maxWidth: '92vw',
    });

    dialogRef.afterClosed().subscribe(async (result) => {
      if (result) {
        const refreshed = await this.firebase.refreshCurrentUser();
        await this.loadUserLists(refreshed);
      }
    });
  }

  async deleteMyList(list: List, event: MouseEvent) {
    if (!this.currentUser) return;
    const confirmed = await this.confirmAction(
      'Delete List?',
      `Are you sure you want to delete "${list.name}"?`,
      'fa-trash-can',
      'Delete',
      'warn',
    );
    if (!confirmed) return;
    await this.firebase.deleteList(this.currentUser, list);
    if (list.id) {
      await this.firebase.removeRecentList(list.id);
    }
    this.recentListItems = this.recentListItems.filter(
      (item) => item.list.id !== list.id,
    );
    this.updateNewItemCounts();
    const refreshed = await this.firebase.refreshCurrentUser();
    await this.loadUserLists(refreshed);
  }

  async unsaveList(list: List, event: MouseEvent) {
    if (!this.currentUser) return;
    const confirmed = await this.confirmAction(
      'Unsave List?',
      `Remove "${list.name}" from your Saved Lists?`,
      'fa-bookmark',
      'Remove',
    );
    if (!confirmed) return;
    await this.firebase.removeFromSavedLists(this.currentUser, list);
    const refreshed = await this.firebase.refreshCurrentUser();
    await this.loadUserLists(refreshed);
  }

  changeName() {
    if (!this.currentUser) return;
    const dialogRef = this.dialog.open(ChangeNameComponent, {
      data: {
        id: this.currentUser.id,
        name: this.currentUser.name,
      },
      width: '440px',
      maxWidth: '92vw',
    });

    dialogRef.afterClosed().subscribe(async (result) => {
      if (result) {
        const refreshed = await this.firebase.refreshCurrentUser();
        await this.loadUserLists(refreshed);
        await this.loadRecentLists();
      }
    });
  }

  async removeList(list: List, event: MouseEvent) {
    const confirmed = await this.confirmAction(
      'Remove Recent List?',
      `Remove "${list.name}" from Recent Lists?`,
      'fa-clock-rotate-left',
      'Remove',
    );
    if (!confirmed) return;
    this.recentListItems = this.recentListItems.filter(
      (item) => item.list.id !== list.id,
    );
    this.updateNewItemCounts();

    if (list.id) {
      void this.firebase.removeRecentList(list.id);
    }
  }
}
