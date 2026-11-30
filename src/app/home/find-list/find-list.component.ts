import { Component } from '@angular/core';
import { MatDialogRef } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { SearchableListResult } from 'src/models/list';
import { FirebaseService } from 'src/services/firebase.service';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

@Component({
  selector: 'app-find-list',
  templateUrl: './find-list.component.html',
  styleUrls: ['./find-list.component.css'],
  standalone: false,
})
export class FindListComponent {
  email: string = '';
  searching: boolean = false;
  hasSearched: boolean = false;
  results: SearchableListResult[] = [];
  errorMessage: string = '';

  constructor(
    private firebase: FirebaseService,
    private router: Router,
    public dialogRef: MatDialogRef<FindListComponent>,
  ) {}

  get isValidEmail(): boolean {
    const trimmed = this.email.trim();
    return trimmed.length > 0 && trimmed.length <= 254 && EMAIL_REGEX.test(trimmed);
  }

  onEmailChange(): void {
    if (this.errorMessage) {
      this.errorMessage = '';
    }
  }

  async search(): Promise<void> {
    if (this.searching) return;

    const trimmed = this.email.trim();
    if (!this.isValidEmail) {
      this.errorMessage = 'Please enter a valid email address.';
      this.hasSearched = false;
      this.results = [];
      return;
    }

    this.searching = true;
    this.errorMessage = '';
    this.hasSearched = false;

    try {
      this.results = await this.firebase.searchListsByEmail(trimmed);
      this.hasSearched = true;
    } catch (error: any) {
      const code: string = error?.code || '';
      if (code.includes('resource-exhausted')) {
        this.errorMessage =
          'Too many searches. Please try again in a few minutes.';
      } else if (code.includes('invalid-argument')) {
        this.errorMessage = 'Please enter a valid email address.';
      } else {
        this.errorMessage =
          'Unable to search right now. Please try again later.';
      }
      this.results = [];
    } finally {
      this.searching = false;
    }
  }

  openList(result: SearchableListResult): void {
    this.dialogRef.close();
    this.router.navigate(['/list', result.id]);
  }
}
