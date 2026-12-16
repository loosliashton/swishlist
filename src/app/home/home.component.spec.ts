import { NO_ERRORS_SCHEMA } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Router } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { MatMenuModule } from '@angular/material/menu';
import { MatSnackBar } from '@angular/material/snack-bar';
import { BehaviorSubject } from 'rxjs';

import { HomeComponent } from './home.component';
import { RecentListComponent } from '../list/recent-list/recent-list.component';
import { FirebaseService } from 'src/services/firebase.service';
import { StorageService } from 'src/services/storage.service';
import { List } from 'src/models/list';
import { User } from 'src/models/user';

describe('HomeComponent', () => {
  let component: HomeComponent;
  let fixture: ComponentFixture<HomeComponent>;
  let authReadySubject: BehaviorSubject<boolean>;
  let currentUserSubject: BehaviorSubject<User | null>;
  let firebaseSpy: jasmine.SpyObj<FirebaseService>;
  let storageSpy: jasmine.SpyObj<StorageService>;
  let routerSpy: jasmine.SpyObj<Router>;
  let snackbarSpy: jasmine.SpyObj<MatSnackBar>;
  let dialogSpy: jasmine.SpyObj<MatDialog>;

  beforeEach(async () => {
    sessionStorage.clear();
    authReadySubject = new BehaviorSubject<boolean>(false);
    currentUserSubject = new BehaviorSubject<User | null>(null);

    firebaseSpy = jasmine.createSpyObj(
      'FirebaseService',
      [
        'refreshCurrentUser',
        'sortListIdsByLastOpened',
        'getCachedLists',
        'getCachedListsWithCreators',
        'getLists',
        'getListsWithCreators',
        'getSortedRecentListIds',
        'getListLastViewed',
        'removeRecentLists',
      ],
      {
        authReady$: authReadySubject.asObservable(),
        currentUser$: currentUserSubject.asObservable(),
        currentUser: null,
      },
    );
    firebaseSpy.refreshCurrentUser.and.resolveTo(null);
    firebaseSpy.sortListIdsByLastOpened.and.callFake(
      (ids?: string[]) => ids ?? [],
    );
    firebaseSpy.getCachedLists.and.returnValue(null);
    firebaseSpy.getCachedListsWithCreators.and.returnValue(null);
    firebaseSpy.getLists.and.resolveTo([]);
    firebaseSpy.getListsWithCreators.and.resolveTo([]);
    firebaseSpy.getSortedRecentListIds.and.returnValue([]);
    firebaseSpy.getListLastViewed.and.returnValue(null);
    firebaseSpy.removeRecentLists.and.resolveTo();

    storageSpy = jasmine.createSpyObj('StorageService', [
      'getThemePreference',
      'setThemePreference',
    ]);
    storageSpy.getThemePreference.and.returnValue('default');

    routerSpy = jasmine.createSpyObj('Router', ['navigate']);
    snackbarSpy = jasmine.createSpyObj('MatSnackBar', ['open']);
    dialogSpy = jasmine.createSpyObj('MatDialog', ['open']);

    await TestBed.configureTestingModule({
      declarations: [HomeComponent],
      imports: [
        CommonModule,
        NoopAnimationsModule,
        MatMenuModule,
        RecentListComponent,
      ],
      providers: [
        { provide: Router, useValue: routerSpy },
        { provide: FirebaseService, useValue: firebaseSpy },
        { provide: MatSnackBar, useValue: snackbarSpy },
        { provide: MatDialog, useValue: dialogSpy },
        { provide: StorageService, useValue: storageSpy },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    fixture = TestBed.createComponent(HomeComponent);
    component = fixture.componentInstance;
  });

  afterEach(() => {
    sessionStorage.clear();
  });

  it('should create', () => {
    fixture.detectChanges();
    expect(component).toBeTruthy();
  });

  it('should compute and render new item badges only for Saved Lists, never My Lists or Recent Lists', async () => {
    const alice: User = {
      id: 'alice',
      name: 'Alice',
      email: 'alice@example.com',
      lists: ['my-1'],
      savedLists: ['saved-1', 'saved-2'],
      recentLists: { 'recent-1': '2026-12-10T00:00:00.000Z' },
      savedListLastViewed: {
        'saved-1': '2026-12-10T00:00:00.000Z',
        'saved-2': '2026-12-10T00:00:00.000Z',
      },
    };
    const bob: User = { id: 'bob', name: 'Bob', email: 'bob@example.com' };

    const myList: List = {
      id: 'my-1',
      name: 'My Wishlist',
      creatorID: 'alice',
      items: [
        {
          name: 'Own Item',
          url: '',
          purchased: false,
          details: '',
          addedAt: '2026-12-12T00:00:00.000Z',
        },
      ],
    };
    const savedListOne: List = {
      id: 'saved-1',
      name: 'Bob Birthday',
      creatorID: 'bob',
      items: [
        {
          name: 'Old Item',
          url: '',
          purchased: false,
          details: '',
          addedAt: '2026-12-09T00:00:00.000Z',
        },
        {
          name: 'New Item A',
          url: '',
          purchased: false,
          details: '',
          addedAt: '2026-12-11T00:00:00.000Z',
        },
        {
          name: 'New Item B',
          url: '',
          purchased: false,
          details: '',
          addedAt: '2026-12-12T00:00:00.000Z',
        },
      ],
    };
    const savedListTwo: List = {
      id: 'saved-2',
      name: 'Unchanged Saved',
      creatorID: 'bob',
      items: [
        {
          name: 'Legacy Item',
          url: '',
          purchased: false,
          details: '',
        },
      ],
    };
    const recentList: List = {
      id: 'recent-1',
      name: 'Carol List',
      creatorID: 'carol',
      items: [
        {
          name: 'Recent New',
          url: '',
          purchased: false,
          details: '',
          addedAt: '2026-12-11T12:00:00.000Z',
        },
      ],
    };

    firebaseSpy.getLists.and.resolveTo([myList]);
    firebaseSpy.getListsWithCreators.and.callFake(async (ids: string[]) => {
      if (ids.includes('saved-1')) {
        return [
          { list: savedListOne, creator: bob },
          { list: savedListTwo, creator: bob },
        ];
      }
      if (ids.includes('recent-1')) {
        return [
          {
            list: recentList,
            creator: { id: 'carol', name: 'Carol', email: 'c@example.com' },
          },
        ];
      }
      return [];
    });
    firebaseSpy.getSortedRecentListIds.and.returnValue(['recent-1']);
    firebaseSpy.getListLastViewed.and.returnValue('2026-12-10T00:00:00.000Z');

    fixture.detectChanges();
    currentUserSubject.next(alice);
    authReadySubject.next(true);

    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    expect(component.getNewItemCount(myList)).toBe(0);
    expect(component.getNewItemCount(savedListOne)).toBe(2);
    expect(component.getNewItemCount(savedListTwo)).toBe(0);
    expect(component.getNewItemCount(recentList)).toBe(0);
    expect(component.savedNewItemsCount).toBe(2);

    const columns: NodeListOf<HTMLElement> =
      fixture.nativeElement.querySelectorAll('.dashboard-column');
    expect(columns.length).toBe(3);
    expect(columns[0].querySelector('.new-items-badge')).toBeNull();
    expect(
      columns[1].querySelector('.new-items-badge')?.textContent?.trim(),
    ).toBe('+2 new');
    expect(columns[2].querySelector('.new-items-badge')).toBeNull();

    const tabBadges: NodeListOf<HTMLElement> =
      fixture.nativeElement.querySelectorAll('.tab-badge');
    expect(tabBadges.length).toBe(1);
    expect(tabBadges[0].textContent?.trim()).toBe('2');
  });

  it('should not render badges for signed-out Recent Lists and should cap Saved Lists tab badge at 99+', async () => {
    const manyNewItems = Array.from({ length: 105 }, (_, i) => ({
      name: `Item ${i}`,
      url: '',
      purchased: false,
      details: '',
      addedAt: '2026-12-11T00:00:00.000Z',
    }));
    const recentList: List = {
      id: 'recent-signed-out',
      name: 'Shared List',
      creatorID: 'bob',
      items: manyNewItems,
    };

    firebaseSpy.getSortedRecentListIds.and.returnValue(['recent-signed-out']);
    firebaseSpy.getListsWithCreators.and.resolveTo([
      {
        list: recentList,
        creator: { id: 'bob', name: 'Bob', email: 'b@example.com' },
      },
    ]);
    firebaseSpy.getListLastViewed.and.returnValue('2026-12-10T00:00:00.000Z');

    fixture.detectChanges();
    authReadySubject.next(true);

    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    expect(component.getNewItemCount(recentList)).toBe(0);
    expect(component.savedNewItemsCount).toBe(0);
    expect(fixture.nativeElement.querySelector('.new-items-badge')).toBeNull();

    const alice: User = {
      id: 'alice',
      name: 'Alice',
      email: 'alice@example.com',
      lists: [],
      savedLists: ['saved-huge'],
      savedListLastViewed: { 'saved-huge': '2026-12-10T00:00:00.000Z' },
    };
    const hugeSavedList: List = {
      id: 'saved-huge',
      name: 'Huge Saved List',
      creatorID: 'bob',
      items: manyNewItems,
    };
    firebaseSpy.getListsWithCreators.and.resolveTo([
      {
        list: hugeSavedList,
        creator: { id: 'bob', name: 'Bob', email: 'b@example.com' },
      },
    ]);

    currentUserSubject.next(alice);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    expect(component.getNewItemCount(hugeSavedList)).toBe(105);
    expect(component.savedNewItemsCount).toBe(105);
    expect(component.formatTabBadge(105)).toBe('99+');
    expect(
      fixture.nativeElement.querySelector('.tab-badge')?.textContent?.trim(),
    ).toBe('99+');
    expect(
      fixture.nativeElement
        .querySelector('.new-items-badge')
        ?.textContent?.trim(),
    ).toBe('+105 new');
  });

  it('should clear Saved Lists badges when savedListLastViewed advances past new items', async () => {
    const aliceInitial: User = {
      id: 'alice',
      name: 'Alice',
      email: 'alice@example.com',
      lists: [],
      savedLists: ['saved-1'],
      savedListLastViewed: { 'saved-1': '2026-12-10T00:00:00.000Z' },
    };
    const bob: User = { id: 'bob', name: 'Bob', email: 'bob@example.com' };
    const savedList: List = {
      id: 'saved-1',
      name: 'Bob Wishlist',
      creatorID: 'bob',
      items: [
        {
          name: 'New Gift',
          url: '',
          purchased: false,
          details: '',
          addedAt: '2026-12-11T00:00:00.000Z',
        },
      ],
    };

    firebaseSpy.getListsWithCreators.and.resolveTo([
      { list: savedList, creator: bob },
    ]);
    firebaseSpy.getListLastViewed.and.callFake(
      (id: string, user?: User | null) =>
        user?.savedListLastViewed?.[id] ?? user?.recentLists?.[id] ?? null,
    );

    fixture.detectChanges();
    currentUserSubject.next(aliceInitial);
    authReadySubject.next(true);

    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    expect(component.savedNewItemsCount).toBe(1);
    expect(
      fixture.nativeElement.querySelector('.new-items-badge')?.textContent?.trim(),
    ).toBe('+1 new');

    currentUserSubject.next({
      ...aliceInitial,
      savedListLastViewed: { 'saved-1': '2026-12-12T00:00:00.000Z' },
    });
    fixture.detectChanges();

    expect(component.getNewItemCount(savedList)).toBe(0);
    expect(component.savedNewItemsCount).toBe(0);
    expect(fixture.nativeElement.querySelector('.new-items-badge')).toBeNull();
  });
});
