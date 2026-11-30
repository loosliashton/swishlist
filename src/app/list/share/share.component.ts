import { Component, Inject } from '@angular/core';
import { MAT_DIALOG_DATA } from '@angular/material/dialog';
import { FirebaseService } from 'src/services/firebase.service';
import { Clipboard } from '@angular/cdk/clipboard';
import { List } from 'src/models/list';
import { MatSnackBar } from '@angular/material/snack-bar';

@Component({
  selector: 'app-share',
  templateUrl: './share.component.html',
  styleUrl: './share.component.css',
  standalone: false,
})
export class ShareComponent {
  shareUrl: string = '';
  list: List;
  isOwner: boolean = false;
  searchable: boolean = false;
  savingSearchable: boolean = false;
  loading: boolean = true;
  readonly canNativeShare: boolean =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  constructor(
    @Inject(MAT_DIALOG_DATA) public data: any,
    private firebase: FirebaseService,
    private clipboard: Clipboard,
    private snackbar: MatSnackBar,
  ) {
    this.list = data.list;
    this.isOwner = !!data.isOwner;
    this.searchable =
      typeof this.list?.searchable === 'boolean'
        ? this.list.searchable
        : (this.list?.type ?? 'gift') === 'gift';
  }

  ngOnInit() {
    this.firebase
      .createAndAddShortUrl(this.list)
      .then((url) => {
        this.shareUrl = `https://swishlist.cc/${url}`;
        this.loading = false;
      })
      .catch((error) => {
        console.error('Error creating short URL:', error);
        this.shareUrl = `https://swishlist.cc/list/${this.list.id}`;
        this.loading = false;
      });
  }

  async toggleSearchable(nextValue: boolean) {
    if (!this.isOwner || !this.list?.id || this.savingSearchable) return;
    const prevValue = this.searchable;
    this.searchable = nextValue;
    this.savingSearchable = true;

    const ok = await this.firebase.updateListSearchable(
      this.list.id,
      nextValue,
    );
    this.savingSearchable = false;

    if (ok) {
      this.list.searchable = nextValue;
      this.snackbar.open(
        nextValue
          ? 'People with your email can now find this list.'
          : 'This list is now link-only.',
        'Dismiss',
        { duration: 3000 },
      );
    } else {
      this.searchable = prevValue;
      this.snackbar.open(
        'Could not update privacy setting. Please try again.',
        'Dismiss',
        { duration: 3000 },
      );
    }
  }

  async shareLink(): Promise<void> {
    if (!this.canNativeShare || !this.shareUrl || this.loading) return;
    try {
      await navigator.share({
        title: 'Check out my list!',
        text: 'Here is a link to my list:',
        url: this.shareUrl,
      });
    } catch (error) {
      console.log('Error sharing', error);
    }
  }

  copyToClipboard() {
    this.clipboard.copy(this.shareUrl);
    this.snackbar.open('Copied to clipboard!', 'Dismiss', {
      duration: 3000,
    });
  }
}
