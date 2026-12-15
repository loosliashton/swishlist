import { Component, OnInit, Inject } from '@angular/core';
import { Router } from '@angular/router';
import { CommonModule } from '@angular/common';
import {
  MatDialogModule,
  MAT_DIALOG_DATA,
  MatDialogRef,
  MatDialog,
} from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { List } from 'src/models/list';
import { Item } from 'src/models/item';
import { FirebaseService } from 'src/services/firebase.service';
import { RecentListComponent } from 'src/app/list/recent-list/recent-list.component';
import { MatSnackBar } from '@angular/material/snack-bar';
import { AddItemComponent } from '../../add-item/add-item.component';
import { RecentListsModalFunctionality } from './recent-lists-modal-functionality.enum';
import { User } from 'src/models/user';
import { countItemsAddedSince } from 'src/utils/list-updates';

@Component({
  selector: 'app-recent-lists-modal',
  imports: [CommonModule, MatDialogModule, MatButtonModule, RecentListComponent],
  templateUrl: './recent-lists-modal.component.html',
  styleUrl: './recent-lists-modal.component.css',
})
export class RecentListsModalComponent implements OnInit {
  recentListItems: { list: List; creator: User | null }[] = [];
  newItemCounts: Record<string, number> = {};
  loading: boolean = false;
  copyLoading: boolean = false;
  needsAuth: boolean = false;
  signingIn: boolean = false;
  functionality: RecentListsModalFunctionality =
    RecentListsModalFunctionality.NavigateToList;
  item: Item | null = null;
  title: string;
  currentListId: string | null = null;
  private activeUser: User | null = null;

  constructor(
    private router: Router,
    private firebase: FirebaseService,
    private snackbar: MatSnackBar,
    public dialogRef: MatDialogRef<RecentListsModalComponent>,
    public dialog: MatDialog,
    @Inject(MAT_DIALOG_DATA)
    public data: {
      item: Item;
      functionality: RecentListsModalFunctionality;
      currentListId?: string;
    },
  ) {
    this.item = data.item;
    this.currentListId = data.currentListId || null;
    this.functionality = data.functionality;
    switch (this.functionality) {
      case RecentListsModalFunctionality.AddItemToList:
        this.title = 'Select a list to add to:';
        break;
      case RecentListsModalFunctionality.CopyItemToList:
        this.title = 'Select a list to copy to:';
        break;
      case RecentListsModalFunctionality.NavigateToList:
      default:
        this.title = 'Select a list to view:';
        break;
    }
  }

  get isNavigateMode(): boolean {
    return this.functionality === RecentListsModalFunctionality.NavigateToList;
  }

  getNewItemCount(list: List): number {
    return list.id ? (this.newItemCounts[list.id] ?? 0) : 0;
  }

  private isOwnList(list: List): boolean {
    if (!this.activeUser) {
      return false;
    }
    if (this.activeUser.id && list.creatorID === this.activeUser.id) {
      return true;
    }
    if (this.activeUser.uid && list.creatorUid === this.activeUser.uid) {
      return true;
    }
    return !!(list.id && this.activeUser.lists?.includes(list.id));
  }

  private updateNewItemCounts(): void {
    if (!this.isNavigateMode) {
      this.newItemCounts = {};
      return;
    }
    const counts: Record<string, number> = {};
    for (const { list } of this.recentListItems) {
      if (!list.id || this.isOwnList(list)) continue;
      const lastViewed = this.firebase.getListLastViewed(
        list.id,
        this.activeUser,
      );
      counts[list.id] = countItemsAddedSince(list.items, lastViewed);
    }
    this.newItemCounts = counts;
  }

  async ngOnInit() {
    this.needsAuth = false;

    if (this.firebase.isAuthReady) {
      const cachedUser = this.firebase.currentUser;
      if (this.isNavigateMode) {
        this.activeUser = cachedUser;
        const sortedIds = this.firebase
          .getSortedRecentListIds(cachedUser)
          .filter((id) => id !== this.currentListId);
        if (!sortedIds.length) {
          this.recentListItems = [];
          this.updateNewItemCounts();
          this.loading = false;
        } else {
          const topIds = sortedIds.slice(0, 10);
          const cachedItems = this.firebase.getCachedListsWithCreators(topIds);
          if (cachedItems) {
            this.recentListItems = cachedItems;
            this.updateNewItemCounts();
            this.loading = false;
          } else {
            this.loading = true;
          }
        }
      } else if (!cachedUser) {
        this.needsAuth = true;
        this.loading = false;
        return;
      } else {
        const cachedLists = this.firebase.getCachedLists(cachedUser, false);
        if (cachedLists) {
          this.recentListItems = cachedLists.map((list) => ({
            list,
            creator: cachedUser,
          }));
          this.loading = false;
        } else {
          this.loading = true;
        }
      }
    } else {
      this.loading = true;
    }

    const user = await this.firebase.waitForAuthReady();

    if (this.isNavigateMode) {
      let activeUser = user;
      if (user) {
        try {
          activeUser = (await this.firebase.refreshCurrentUser()) ?? user;
        } catch (error) {
          console.error('Error refreshing user for recent lists:', error);
        }
      }
      this.activeUser = activeUser;

      const sortedIds = this.firebase
        .getSortedRecentListIds(activeUser)
        .filter((id) => id !== this.currentListId);
      if (!sortedIds.length) {
        this.recentListItems = [];
        this.updateNewItemCounts();
        this.loading = false;
        return;
      }

      const topIds = sortedIds.slice(0, 10);
      const items = await this.firebase.getListsWithCreators(topIds);
      this.recentListItems = items;
      this.updateNewItemCounts();

      const foundIds = new Set(items.map((item) => item.list.id));
      const missingIds = topIds.filter((id) => !foundIds.has(id));
      if (missingIds.length) {
        void this.firebase.removeRecentLists(missingIds);
      }

      this.loading = false;
      return;
    }

    if (!user) {
      this.needsAuth = true;
      this.loading = false;
      return;
    }

    const freshUser = (await this.firebase.refreshCurrentUser()) ?? user;
    const ownedLists = await this.firebase.getLists(freshUser, false);
    this.recentListItems = ownedLists.map((list) => ({
      list,
      creator: freshUser,
    }));
    this.loading = false;
  }

  async signIn() {
    if (this.signingIn) return;
    this.signingIn = true;
    try {
      const user = await this.firebase.signInWithGoogle();
      if (user) {
        this.needsAuth = false;
        await this.ngOnInit();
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

  async selectList(list: List, user: User | null) {
    if (this.functionality === RecentListsModalFunctionality.NavigateToList) {
      this.router.navigate(['/list', list.id], {
        state: { list: list, user: user },
      });
      this.dialogRef.close();
    } else if (
      this.functionality === RecentListsModalFunctionality.AddItemToList
    ) {
      await this.selectListForItemCopy(list, true);
    } else if (
      this.functionality === RecentListsModalFunctionality.CopyItemToList
    ) {
      await this.selectListForItemCopy(list, false);
    }
  }

  async selectListForItemCopy(list: List, customizeItem: boolean) {
    if (this.copyLoading) {
      return;
    }

    if (customizeItem) {
      // Open the AddItemComponent to allow for edits before copying.
      const dialogRef = this.dialog.open(AddItemComponent, {
        data: { list, item: this.item, newItem: true },
        width: '90vw',
        maxWidth: '600px',
      });

      dialogRef.afterClosed().subscribe((result) => {
        if (result) {
          // The AddItemComponent has modified the list object. Save it and navigate.
          this.saveAndClose(list, true);
        }
      });
    } else {
      // Reset 'purchased' status and addedAt for the new copy.
      const itemCopy: Item = {
        ...this.item!,
        purchased: false,
        addedAt: new Date().toISOString(),
      };
      if (!list.items) list.items = [];
      list.items.push(itemCopy);
      await this.saveAndClose(list);
    }
  }

  private async saveAndClose(list: List, navigate: boolean = false) {
    this.copyLoading = true;
    try {
      await this.firebase.saveList(list);
      if (navigate) {
        this.snackbar.open('Item added', 'Close', { duration: 3000 });
        // Navigate to the list view, prevent going back to the share target.
        this.router.navigate(['/list', list.id], { replaceUrl: true });
      } else {
        const snack = this.snackbar.open('Item added', 'Go to List', {
          duration: 3000,
        });
        snack.onAction().subscribe(() => {
          this.dialog.closeAll();
          this.router.navigate(['/list', list.id]);
        });
      }
      this.dialogRef.close(list.id);
    } catch (error) {
      console.error('Error adding item:', error);
      this.snackbar.open('Failed to add item. Please try again.', 'Close', {
        duration: 3000,
      });
    } finally {
      this.copyLoading = false;
    }
  }
}
