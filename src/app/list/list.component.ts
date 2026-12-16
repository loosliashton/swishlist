import { ChangeDetectorRef, Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { FirebaseService } from '../../services/firebase.service';
import { List, ListType } from '../../models/list';
import { User } from '../../models/user';
import { Item } from '../../models/item';
import { MatDialog } from '@angular/material/dialog';
import { ItemComponent } from './item/item.component';
import { AddItemComponent } from './add-item/add-item.component';
import { SpoilerPromptComponent } from './spoiler-prompt/spoiler-prompt.component';
import { Title } from '@angular/platform-browser';
import { SuggestionsComponent } from './suggestions/suggestions.component';
import { ShareComponent } from './share/share.component';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom, Subscription } from 'rxjs';
import { CdkDragDrop, moveItemInArray } from '@angular/cdk/drag-drop';
import { RecentListsModalComponent } from './item/recent-lists-modal/recent-lists-modal.component';
import { RecentListsModalFunctionality } from './item/recent-lists-modal/recent-lists-modal-functionality.enum';
import { getItemFaviconUrl } from '../../utils/favicon';
import { countItemsAddedSince, isItemAddedSince } from '../../utils/list-updates';
import { ConfirmDialogComponent } from '../shared/confirm-dialog/confirm-dialog.component';

@Component({
  selector: 'app-list',
  templateUrl: './list.component.html',
  styleUrl: './list.component.css',
  standalone: false,
})
export class ListComponent implements OnInit, OnDestroy {
  list: List | undefined;
  creator: User | undefined;
  currentUser: User | null = null;
  spoilers: boolean = false;
  loading: boolean = true;
  saveListLoading: boolean = false;
  cancelEditListLoading: boolean = false;
  savingBookmark: boolean = false;
  editing: boolean = false;
  userHasSavedSetting = false;
  animateInteractions: boolean = false;
  listViewSeq: number = 0;
  previousLastViewed: string | null = null;
  private dismissedNewItemKeys = new Set<string>();
  readonly itemLeaveAnimation = (): string =>
    this.animateInteractions ? 'swish-leave-collapse' : '';
  private loadedListId: string | null = null;
  private interactionRafId: number | null = null;
  private failedFavicons = new Set<string>();
  private subscriptions: Subscription[] = [];

  constructor(
    private route: ActivatedRoute,
    private firebase: FirebaseService,
    public dialog: MatDialog,
    private titleService: Title,
    private snackbar: MatSnackBar,
    private cdr: ChangeDetectorRef,
  ) {}

  getItemFaviconUrl(item: Item): string | null {
    const faviconUrl = getItemFaviconUrl(item);
    if (!faviconUrl || this.failedFavicons.has(faviconUrl)) {
      return null;
    }
    return faviconUrl;
  }

  onFaviconError(faviconUrl: string): void {
    this.failedFavicons.add(faviconUrl);
  }

  get isOwner(): boolean {
    return !!this.currentUser && this.currentUser.id === this.list?.creatorID;
  }

  get isGiftList(): boolean {
    return (this.list?.type ?? 'gift') === 'gift';
  }

  get isListSaved(): boolean {
    return (
      !!this.list?.id &&
      !!this.currentUser?.savedLists?.includes(this.list.id)
    );
  }

  get showLastModified(): boolean {
    return !this.loading && !this.isOwner && !!this.lastModifiedText;
  }

  get newItemsCount(): number {
    if (this.loading || this.isOwner || !this.isListSaved) return 0;
    return countItemsAddedSince(this.list?.items, this.previousLastViewed);
  }

  get showNewItemsNotice(): boolean {
    return this.newItemsCount > 0;
  }

  get newItemsNoticeText(): string {
    const count = this.newItemsCount;
    return count === 1
      ? '1 item added since last viewed'
      : `${count} items added since last viewed`;
  }

  private getItemDismissKey(item: Item): string {
    return `${item.addedAt ?? ''}\0${item.name}\0${item.url}\0${item.details}`;
  }

  isItemNew(item: Item): boolean {
    return (
      !this.loading &&
      !this.isOwner &&
      this.isListSaved &&
      !this.dismissedNewItemKeys.has(this.getItemDismissKey(item)) &&
      isItemAddedSince(item, this.previousLastViewed)
    );
  }

  get lastModifiedText(): string | null {
    return this.formatLastModified(this.list?.lastModified);
  }

  get lastModifiedTooltip(): string | null {
    if (!this.list?.lastModified) return null;
    const date = new Date(this.list.lastModified);
    if (isNaN(date.getTime())) return null;
    return date.toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  }

  formatLastModified(
    isoString?: string,
    now: Date = new Date(),
  ): string | null {
    if (!isoString) return null;
    const date = new Date(isoString);
    if (isNaN(date.getTime())) return null;

    const diffMs = now.getTime() - date.getTime();
    const minuteMs = 60_000;
    const hourMs = 3_600_000;
    const dayMs = 86_400_000;

    if (diffMs < minuteMs) {
      return 'Last updated just now';
    }
    if (diffMs < hourMs) {
      const minutes = Math.floor(diffMs / minuteMs);
      return `Last updated ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`;
    }
    if (diffMs < dayMs) {
      const hours = Math.floor(diffMs / hourMs);
      return `Last updated ${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
    }
    if (diffMs < 7 * dayMs) {
      const days = Math.floor(diffMs / dayMs);
      return days === 1
        ? 'Last updated yesterday'
        : `Last updated ${days} days ago`;
    }

    const formatted = date.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    return `Last updated ${formatted}`;
  }

  async ngOnInit() {
    this.subscriptions.push(
      this.firebase.currentUser$.subscribe((user) => {
        this.currentUser = user;
        if (this.list && this.isOwner) {
          this.spoilers = false;
          this.userHasSavedSetting = false;
          this.previousLastViewed = null;
        } else if (this.list?.id && this.isGiftList) {
          this.userHasSavedSetting = this.checkIfUserHasSavedSpoilerSetting();
        }
        if (this.list && !this.isListSaved) {
          this.previousLastViewed = null;
        }
        this.cdr.detectChanges();
      }),
      this.route.paramMap.subscribe(async (params) => {
        this.editing = false;
        this.animateInteractions = false;
        this.previousLastViewed = null;
        this.dismissedNewItemKeys.clear();
        const id = params.get('id');
        if (!id) return;

        if (this.loadedListId && this.loadedListId !== id) {
          this.listViewSeq++;
          if (typeof window !== 'undefined') {
            window.scrollTo({ top: 0 });
          }
        }
        this.loadedListId = id;

        const { passedList, passedUser } = this.initializeFromState();

        if (
          passedList &&
          passedList.id === id &&
          passedUser &&
          passedUser.id === passedList.creatorID &&
          this.firebase.isAuthReady
        ) {
          this.list = passedList;
          this.creator = passedUser;
          this.currentUser = this.firebase.currentUser;
          this.firebase.cacheList(this.list);
          this.firebase.cacheUser(this.creator);

          if (
            !this.isGiftList ||
            this.isOwner ||
            this.firebase.hasSpoilerChoice(id)
          ) {
            if (!this.isGiftList || this.isOwner) {
              this.spoilers = false;
              this.userHasSavedSetting = false;
            } else {
              this.spoilers = this.firebase.getSpoilerChoice(id)!;
              this.userHasSavedSetting =
                this.checkIfUserHasSavedSpoilerSetting();
              this.maybePromptSignInForNoSpoilers();
            }
            this.titleService.setTitle(`${this.creator?.name}'s List`);
            this.previousLastViewed =
              !this.isOwner && this.isListSaved
                ? this.firebase.getListLastViewed(id, this.currentUser)
                : null;
            void this.firebase.addRecentList(id);
            this.loading = false;
            this.enableInteractionsAfterPaint();
            return;
          }
        }

        this.loading = true;

        await Promise.all([
          this.loadList(id, passedList),
          this.firebase.waitForAuthReady(),
        ]);
        if (!this.list) {
          this.loading = false;
          this.enableInteractionsAfterPaint();
          this.cdr.detectChanges();
          return;
        }

        this.currentUser = this.firebase.currentUser;
        await this.loadCreator(passedUser);

        // Update the page name
        this.titleService.setTitle(`${this.creator?.name}'s List`);

        this.previousLastViewed =
          !this.isOwner && this.isListSaved
            ? this.firebase.getListLastViewed(id, this.currentUser)
            : null;
        void this.firebase.addRecentList(id);
        await this.manageSpoilerSettings(id);

        this.loading = false;
        this.enableInteractionsAfterPaint();
        this.cdr.detectChanges();
      }),
    );
  }

  ngOnDestroy() {
    if (
      this.interactionRafId !== null &&
      typeof cancelAnimationFrame === 'function'
    ) {
      cancelAnimationFrame(this.interactionRafId);
      this.interactionRafId = null;
    }
    this.subscriptions.forEach((sub) => sub.unsubscribe());
  }

  private enableInteractionsAfterPaint() {
    if (
      this.interactionRafId !== null &&
      typeof cancelAnimationFrame === 'function'
    ) {
      cancelAnimationFrame(this.interactionRafId);
    }
    if (typeof requestAnimationFrame === 'function') {
      this.interactionRafId = requestAnimationFrame(() => {
        this.interactionRafId = null;
        this.animateInteractions = true;
      });
    } else {
      this.animateInteractions = true;
    }
  }

  private initializeFromState(): { passedList: List; passedUser: User } {
    const passedList: List = history.state?.list;
    const passedUser: User = history.state?.user;
    // Consume navigation state to force fetching data on reload
    const { list: _list, user: _user, ...restState } = history.state || {};
    history.replaceState(restState, '');
    return { passedList, passedUser };
  }

  private async loadList(id: string, passedList?: List) {
    // If a list was passed via navigation state and its ID matches the route, use it.
    // Otherwise, fetch the list from Firebase.
    if (passedList && passedList.id === id) {
      this.list = passedList;
      this.firebase.cacheList(this.list);
    } else {
      await this.getList(id);
    }
  }

  private async loadCreator(passedUser?: User) {
    // Get the creator of the list
    // Cache-First: Use passed user if available and valid to avoid DB call
    if (passedUser && passedUser.id === this.list!.creatorID) {
      this.creator = passedUser;
      this.firebase.cacheUser(this.creator);
    } else {
      // Only fetch if we don't have valid passed user data
      await this.firebase.getUserById(this.list!.creatorID).then((creator) => {
        if (!creator) return;
        this.creator = creator;
      });
    }
  }

  private async manageSpoilerSettings(id: string) {
    if (!this.isGiftList || this.isOwner) {
      this.spoilers = false;
      this.userHasSavedSetting = false;
      return;
    }

    // Check if user has set a spoiler preference for this list
    if (this.firebase.hasSpoilerChoice(id)) {
      this.spoilers = this.firebase.getSpoilerChoice(id)!;
    } else {
      // Check to see if the user wants spoilers
      this.spoilers = await this.openSpoilerPrompt();
    }

    this.maybePromptSignInForNoSpoilers();

    // Check if user has saved a spoiler setting for this list
    this.userHasSavedSetting = this.checkIfUserHasSavedSpoilerSetting();
  }

  private maybePromptSignInForNoSpoilers() {
    if (!this.currentUser && !this.spoilers) {
      const snack = this.snackbar.open(
        'Sign in with Google to edit your list',
        'Sign In',
        { duration: 5000 },
      );
      snack.onAction().subscribe(async () => {
        try {
          await this.firebase.signInWithGoogle();
        } catch (error) {
          console.error('Google sign-in failed:', error);
        }
      });
    }
  }

  async getList(id: string) {
    await this.firebase.getList(id).then(async (list) => {
      this.list = list as List;
    });
  }

  async setListType(type: ListType) {
    if (!this.isOwner || !this.list) return;
    if (type === 'general' && this.isGiftList) {
      const dialogRef = this.dialog.open(ConfirmDialogComponent, {
        data: {
          title: 'Switch to General List?',
          message:
            'Purchased items will immediately become visible. Are you sure you want to switch?',
          icon: 'fa-list-ul',
          confirmLabel: 'Switch',
        },
        width: '400px',
        maxWidth: '92vw',
      });
      if (!(await firstValueFrom(dialogRef.afterClosed()))) {
        return;
      }
    }
    this.list.type = type;
  }

  async editList() {
    if (!this.isOwner) return;
    if (!this.editing) {
      this.editing = true;
    } else {
      this.cancelEditListLoading = true;
      await this.getList(this.list!.id!);
      this.editing = false;
      this.cancelEditListLoading = false;
    }
  }

  async saveList() {
    if (!this.list || !this.isOwner) return;
    this.saveListLoading = true;
    if (!(await this.firebase.saveList(this.list))) {
      this.snackbar.open('Error saving list', 'Close', { duration: 3000 });
      await this.getList(this.list.id!);
    } else {
      this.snackbar.open('List updated', 'Close', { duration: 3000 });
    }
    this.saveListLoading = false;
    this.editing = false;
    if (this.list?.id) {
      await this.manageSpoilerSettings(this.list.id);
    }
  }

  async saveItemsOnly() {
    if (!this.list?.id) return;
    this.saveListLoading = true;
    const isOwner = this.isOwner;
    if (
      !(await this.firebase.updateListItems(
        this.list.id,
        this.list.items ?? [],
        isOwner,
      ))
    ) {
      this.snackbar.open('Error updating item', 'Close', { duration: 3000 });
      await this.getList(this.list.id);
    } else {
      if (isOwner) {
        const cached = this.firebase.getCachedListsFromIds([this.list.id])?.[0];
        if (cached?.lastModified) {
          this.list.lastModified = cached.lastModified;
        }
      }
      this.snackbar.open('List updated', 'Close', { duration: 3000 });
    }
    this.saveListLoading = false;
  }

  async toggleItemCheck(item: Item) {
    if (!this.isOwner || this.editing || this.isGiftList) return;
    item.purchased = !item.purchased;
    await this.saveItemsOnly();
  }

  async toggleSaveList() {
    if (!this.list || this.savingBookmark) return;
    this.savingBookmark = true;
    try {
      if (!this.currentUser) {
        const user = await this.firebase.signInWithGoogle();
        if (!user) return;
        this.currentUser = user;
        if (this.isOwner) {
          this.spoilers = false;
          this.userHasSavedSetting = false;
          this.snackbar.open('Signed in — this is your list', 'Close', {
            duration: 3000,
          });
          return;
        }
      }

      if (this.isListSaved) {
        await this.firebase.removeFromSavedLists(this.currentUser, this.list);
        this.snackbar.open('Removed from Saved Lists', 'Close', {
          duration: 3000,
        });
      } else {
        await this.firebase.addToSavedLists(this.currentUser, this.list);
        this.snackbar.open('List saved', 'Close', {
          duration: 3000,
        });
      }
    } catch (error) {
      console.error('Error toggling saved list:', error);
      this.snackbar.open('Could not update saved lists', 'Close', {
        duration: 3000,
      });
    } finally {
      this.savingBookmark = false;
    }
  }

  openItemModal(item: Item, itemIndex?: number) {
    if (this.isItemNew(item)) {
      this.dismissedNewItemKeys.add(this.getItemDismissKey(item));
    }
    const dialogRef = this.dialog.open(ItemComponent, {
      data: {
        item: item,
        listId: this.list!.id,
        itemIndex: itemIndex,
        spoilers: this.spoilers,
        isGeneralList: !this.isGiftList,
        isOwner: this.isOwner,
      },
      width: '90vw',
      maxWidth: '500px',
      autoFocus: 'dialog',
    });

    let copiedSub: Subscription | undefined;
    let editSub: Subscription | undefined;
    let removeSub: Subscription | undefined;
    let deleteSub: Subscription | undefined;
    if (dialogRef.componentInstance) {
      copiedSub = dialogRef.componentInstance.copiedListEvent.subscribe(
        (listId: string) => {
          if (this.list?.id === listId) {
            this.refreshData();
          }
        },
      );
      editSub = dialogRef.componentInstance.editItemEvent.subscribe(() => {
        this.editItem(item);
      });
      removeSub = dialogRef.componentInstance.removeItemEvent.subscribe(() => {
        this.removeItemWithoutConfirm(item, itemIndex);
      });
      deleteSub = dialogRef.componentInstance.deleteItemEvent.subscribe(() => {
        const resolvedIndex =
          typeof itemIndex === 'number'
            ? itemIndex
            : (this.list?.items?.indexOf(item) ?? -1);
        if (resolvedIndex !== -1) {
          this.deleteItem(resolvedIndex);
        }
      });
    }

    dialogRef.afterClosed().subscribe((result) => {
      if (copiedSub) copiedSub.unsubscribe();
      if (editSub) editSub.unsubscribe();
      if (removeSub) removeSub.unsubscribe();
      if (deleteSub) deleteSub.unsubscribe();
      if (result) this.saveItemsOnly();
    });
  }

  openAddModal() {
    if (!this.isOwner) return;
    const dialogRef = this.dialog.open(AddItemComponent, {
      data: {
        list: this.list,
        newItem: true,
      },
      width: '90vw',
      maxWidth: '600px',
    });

    dialogRef.afterClosed().subscribe((result) => {
      if (result) this.saveList();
    });
  }

  refreshData() {
    this.firebase.getList(this.list!.id!).then((list) => {
      this.list = list as List;
    });
  }

  async openSpoilerPrompt(): Promise<boolean> {
    const dialogRef = this.dialog.open(SpoilerPromptComponent, {
      data: {
        listId: this.list!.id,
        isAuthenticatedNonOwner: !!this.currentUser,
      },
      width: '440px',
      maxWidth: '92vw',
    });
    const result = await firstValueFrom(dialogRef.afterClosed());
    return !!result;
  }

  async deleteItem(index: number) {
    if (!this.isOwner) return;
    const itemName = this.list?.items?.[index]?.name;
    const dialogRef = this.dialog.open(ConfirmDialogComponent, {
      data: {
        title: 'Delete Item?',
        message: itemName
          ? `Are you sure you want to delete "${itemName}"?`
          : 'Are you sure you want to delete this item?',
        icon: 'fa-trash-can',
        confirmLabel: 'Delete',
        confirmColor: 'warn',
      },
      width: '400px',
      maxWidth: '92vw',
    });
    if (await firstValueFrom(dialogRef.afterClosed())) {
      if (this.list) {
        this.list.items?.splice(index, 1);
        this.saveList();
      }
    }
  }

  async removeItemWithoutConfirm(item: Item, itemIndex?: number) {
    if (!this.isOwner || !this.list?.id) return;
    const freshList = await this.firebase.getList(this.list.id);
    if (freshList) {
      this.list = freshList;
    }
    const items = this.list.items;
    if (!items) return;

    let targetIndex = -1;
    if (typeof itemIndex === 'number' && items[itemIndex]?.name === item.name) {
      targetIndex = itemIndex;
    } else {
      targetIndex = items.findIndex(
        (i) =>
          i.name === item.name &&
          i.url === item.url &&
          i.details === item.details,
      );
    }

    if (targetIndex !== -1) {
      items.splice(targetIndex, 1);
      await this.saveList();
      this.cdr.detectChanges();
    }
  }

  editItem(item: Item) {
    if (!this.isOwner) return;
    const dialogRef = this.dialog.open(AddItemComponent, {
      data: {
        list: this.list,
        item: item,
        newItem: false,
      },
      width: '90vw',
      maxWidth: '600px',
    });

    dialogRef.afterClosed().subscribe((result) => {
      if (result) this.saveList();
    });
  }

  openSuggestionModal() {
    if (!this.isOwner) return;
    this.dialog.open(SuggestionsComponent, {
      data: {
        list: this.list,
      },
      width: '480px',
      maxWidth: '92vw',
    });
  }

  openShareModal() {
    const dialogRef = this.dialog.open(ShareComponent, {
      data: {
        list: this.list,
        isOwner: this.isOwner,
      },
      width: '440px',
      maxWidth: '92vw',
    });

    dialogRef.afterClosed().subscribe(() => {
      this.refreshData();
    });
  }

  dropItem(event: CdkDragDrop<Item[]>) {
    if (!this.isOwner || !this.editing || !this.list?.items) return;
    moveItemInArray(this.list.items, event.previousIndex, event.currentIndex);
  }

  checkIfUserHasSavedSpoilerSetting(): boolean {
    return this.firebase.hasSpoilerChoice(this.list!.id!);
  }

  async resetSpoilerPreference() {
    await this.firebase.removeSpoilerChoice(this.list!.id!);
    await this.manageSpoilerSettings(this.list!.id!);
  }

  openHistoryModal() {
    this.dialog.open(RecentListsModalComponent, {
      data: {
        functionality: RecentListsModalFunctionality.NavigateToList,
        currentListId: this.list?.id || null,
      },
      width: '600px',
    });
  }

  controlsToShow(): string[] {
    if (!this.isOwner || this.editing) {
      return [];
    }
    const controls: string[] = ['add'];
    if (this.list?.items?.length) {
      controls.push('suggestions');
    }
    return controls;
  }
}
