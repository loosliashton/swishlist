import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, ParamMap } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { BehaviorSubject, of } from 'rxjs';

import { ListComponent } from './list.component';
import { FirebaseService } from '../../services/firebase.service';
import { List } from '../../models/list';
import { User } from '../../models/user';

describe('ListComponent', () => {
  let component: ListComponent;
  let fixture: ComponentFixture<ListComponent>;
  let currentUserSubject: BehaviorSubject<User | null>;
  let paramMapSubject: BehaviorSubject<ParamMap>;
  let firebaseSpy: jasmine.SpyObj<FirebaseService>;
  let dialogSpy: jasmine.SpyObj<MatDialog>;
  let snackbarSpy: jasmine.SpyObj<MatSnackBar>;
  let titleSpy: jasmine.SpyObj<Title>;

  const ownerUser: User = {
    id: 'owner-1',
    name: 'Alice',
    email: 'alice@example.com',
  };

  const otherUser: User = {
    id: 'viewer-2',
    name: 'Bob',
    email: 'bob@example.com',
  };

  const savedViewerUser: User = {
    ...otherUser,
    savedLists: ['list-1'],
  };

  function createList(overrides: Partial<List> = {}): List {
    return {
      id: 'list-1',
      name: 'Birthday List',
      type: 'gift',
      creatorID: ownerUser.id!,
      items: [
        {
          name: 'Book',
          url: '',
          purchased: false,
          details: '',
        },
      ],
      lastModified: new Date(Date.now() - 2 * 3_600_000).toISOString(),
      ...overrides,
    };
  }

  beforeEach(async () => {
    currentUserSubject = new BehaviorSubject<User | null>(null);
    paramMapSubject = new BehaviorSubject<ParamMap>(convertToParamMap({}));
    firebaseSpy = jasmine.createSpyObj(
      'FirebaseService',
      [
        'waitForAuthReady',
        'getList',
        'getUserById',
        'addRecentList',
        'cacheList',
        'cacheUser',
        'saveList',
        'updateListItems',
        'getCachedListsFromIds',
        'hasSpoilerChoice',
        'getSpoilerChoice',
        'removeSpoilerChoice',
        'getListLastViewed',
      ],
      {
        currentUser$: currentUserSubject.asObservable(),
        currentUser: null,
        isAuthReady: true,
      },
    );
    (
      Object.getOwnPropertyDescriptor(firebaseSpy, 'currentUser')!
        .get as jasmine.Spy
    ).and.callFake(() => currentUserSubject.value);
    firebaseSpy.waitForAuthReady.and.resolveTo(null);
    firebaseSpy.getList.and.resolveTo(null);
    firebaseSpy.getUserById.and.resolveTo(ownerUser);
    firebaseSpy.addRecentList.and.resolveTo();
    firebaseSpy.updateListItems.and.resolveTo(true);
    firebaseSpy.getCachedListsFromIds.and.returnValue(null);
    firebaseSpy.hasSpoilerChoice.and.returnValue(true);
    firebaseSpy.getSpoilerChoice.and.returnValue(true);
    firebaseSpy.removeSpoilerChoice.and.resolveTo();
    firebaseSpy.getListLastViewed.and.returnValue(null);

    dialogSpy = jasmine.createSpyObj('MatDialog', ['open']);
    snackbarSpy = jasmine.createSpyObj('MatSnackBar', ['open']);
    titleSpy = jasmine.createSpyObj('Title', ['setTitle']);

    await TestBed.configureTestingModule({
      declarations: [ListComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: { paramMap: paramMapSubject.asObservable() },
        },
        { provide: FirebaseService, useValue: firebaseSpy },
        { provide: MatDialog, useValue: dialogSpy },
        { provide: MatSnackBar, useValue: snackbarSpy },
        { provide: Title, useValue: titleSpy },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    fixture = TestBed.createComponent(ListComponent);
    component = fixture.componentInstance;
    component.creator = ownerUser;
    component.loading = false;
  });

  it('should create', () => {
    fixture.detectChanges();
    expect(component).toBeTruthy();
  });

  describe('last modified message visibility', () => {
    it('should show subtle last-modified message when viewing someone else’s list while signed in', () => {
      component.currentUser = otherUser;
      component.list = createList();
      component.loading = false;
      fixture.detectChanges();

      const notice: HTMLElement | null = fixture.nativeElement.querySelector(
        '.last-modified-notice',
      );
      expect(notice).toBeTruthy();
      expect(notice!.textContent).toContain('Last updated 2 hours ago');
      expect(notice!.getAttribute('title')).toBeTruthy();
    });

    it('should show subtle last-modified message when viewing a list while signed out', () => {
      component.currentUser = null;
      component.list = createList();
      component.loading = false;
      fixture.detectChanges();

      const notice: HTMLElement | null = fixture.nativeElement.querySelector(
        '.last-modified-notice',
      );
      expect(notice).toBeTruthy();
      expect(notice!.textContent).toContain('Last updated 2 hours ago');
    });

    it('should hide last-modified message when viewing your own list', () => {
      currentUserSubject.next(ownerUser);
      component.currentUser = ownerUser;
      component.list = createList();
      component.loading = false;
      fixture.detectChanges();

      const notice: HTMLElement | null = fixture.nativeElement.querySelector(
        '.last-modified-notice',
      );
      expect(notice).toBeNull();
    });

    it('should hide last-modified message when list has no lastModified timestamp', () => {
      component.currentUser = otherUser;
      component.list = createList({ lastModified: undefined });
      component.loading = false;
      fixture.detectChanges();

      const notice: HTMLElement | null = fixture.nativeElement.querySelector(
        '.last-modified-notice',
      );
      expect(notice).toBeNull();
    });

    it('should hide last-modified message while loading', () => {
      component.currentUser = otherUser;
      component.list = createList();
      component.loading = true;
      fixture.detectChanges();

      const notice: HTMLElement | null = fixture.nativeElement.querySelector(
        '.last-modified-notice',
      );
      expect(notice).toBeNull();
    });
  });

  describe('formatLastModified', () => {
    const now = new Date('2026-11-26T12:00:00.000Z');

    it('should return null for missing or invalid timestamps', () => {
      expect(component.formatLastModified(undefined, now)).toBeNull();
      expect(component.formatLastModified('not-a-date', now)).toBeNull();
    });

    it('should format timestamps under 1 minute as just now', () => {
      const ts = new Date(now.getTime() - 30_000).toISOString();
      expect(component.formatLastModified(ts, now)).toBe(
        'Last updated just now',
      );
    });

    it('should format singular and plural minutes', () => {
      const oneMin = new Date(now.getTime() - 60_000).toISOString();
      const fiveMins = new Date(now.getTime() - 5 * 60_000).toISOString();
      expect(component.formatLastModified(oneMin, now)).toBe(
        'Last updated 1 minute ago',
      );
      expect(component.formatLastModified(fiveMins, now)).toBe(
        'Last updated 5 minutes ago',
      );
    });

    it('should format singular and plural hours', () => {
      const oneHour = new Date(now.getTime() - 3_600_000).toISOString();
      const fourHours = new Date(now.getTime() - 4 * 3_600_000).toISOString();
      expect(component.formatLastModified(oneHour, now)).toBe(
        'Last updated 1 hour ago',
      );
      expect(component.formatLastModified(fourHours, now)).toBe(
        'Last updated 4 hours ago',
      );
    });

    it('should format yesterday and multiple days ago', () => {
      const yesterday = new Date(now.getTime() - 86_400_000).toISOString();
      const fourDays = new Date(now.getTime() - 4 * 86_400_000).toISOString();
      expect(component.formatLastModified(yesterday, now)).toBe(
        'Last updated yesterday',
      );
      expect(component.formatLastModified(fourDays, now)).toBe(
        'Last updated 4 days ago',
      );
    });

    it('should format dates 7 or more days ago as a readable date', () => {
      const older = '2026-10-15T12:00:00.000Z';
      const result = component.formatLastModified(older, now);
      expect(result).toBeTruthy();
      expect(result!.startsWith('Last updated ')).toBeTrue();
      expect(result).toContain('2026');
    });
  });

  describe('saveItemsOnly', () => {
    it('should not update lastModified when a non-owner updates items', async () => {
      component.currentUser = otherUser;
      component.list = createList();

      await component.saveItemsOnly();

      expect(firebaseSpy.updateListItems).toHaveBeenCalledWith(
        'list-1',
        component.list.items!,
        false,
      );
    });

    it('should update lastModified when the owner updates items', async () => {
      component.currentUser = ownerUser;
      component.list = createList({ type: 'general' });

      await component.saveItemsOnly();

      expect(firebaseSpy.updateListItems).toHaveBeenCalledWith(
        'list-1',
        component.list.items!,
        true,
      );
    });
  });

  describe('item favicons', () => {
    it('should render a favicon for items with a valid URL and omit it for items without a URL', () => {
      component.currentUser = ownerUser;
      component.list = createList({
        items: [
          {
            name: 'Coffee Mug',
            url: 'https://www.target.com/p/mug',
            purchased: false,
            details: '',
          },
          {
            name: 'Homemade Cake',
            url: '',
            purchased: false,
            details: '',
          },
        ],
      });
      fixture.detectChanges();

      const cards: NodeListOf<HTMLElement> =
        fixture.nativeElement.querySelectorAll('.list-item-card');
      expect(cards.length).toBe(2);

      const firstFavicon = cards[0].querySelector(
        'img.item-favicon',
      ) as HTMLImageElement | null;
      expect(firstFavicon).toBeTruthy();
      expect(firstFavicon!.src).toBe(
        'https://www.google.com/s2/favicons?domain=www.target.com&sz=64',
      );

      const secondFavicon = cards[1].querySelector('img.item-favicon');
      expect(secondFavicon).toBeNull();
    });

    it('should hide the favicon if the image fails to load', () => {
      component.currentUser = ownerUser;
      component.list = createList({
        items: [
          {
            name: 'Gadget',
            url: 'https://example.com/gadget',
            purchased: false,
            details: '',
          },
        ],
      });
      fixture.detectChanges();

      const favicon = fixture.nativeElement.querySelector(
        'img.item-favicon',
      ) as HTMLImageElement | null;
      expect(favicon).toBeTruthy();

      favicon!.dispatchEvent(new Event('error'));
      fixture.detectChanges();

      expect(
        fixture.nativeElement.querySelector('img.item-favicon'),
      ).toBeNull();
    });
  });

  describe('items added since last viewed', () => {
    it('should show singular notice and New badge only (without tinted card class) for a saved list when 1 new item was added', () => {
      fixture.detectChanges();
      currentUserSubject.next(savedViewerUser);
      component.previousLastViewed = '2026-12-10T00:00:00.000Z';
      component.list = createList({
        items: [
          {
            name: 'Older Item',
            url: '',
            purchased: false,
            details: '',
            addedAt: '2026-12-09T00:00:00.000Z',
          },
          {
            name: 'Legacy Item',
            url: '',
            purchased: false,
            details: '',
          },
          {
            name: 'Brand New Item',
            url: '',
            purchased: false,
            details: '',
            addedAt: '2026-12-11T00:00:00.000Z',
          },
        ],
      });
      component.loading = false;
      fixture.detectChanges();

      const notice: HTMLElement | null =
        fixture.nativeElement.querySelector('.new-items-notice');
      expect(notice).toBeTruthy();
      expect(notice!.textContent).toContain('1 item added since last viewed');
      expect(
        fixture.nativeElement.querySelector('.list-item-card.newly-added'),
      ).toBeNull();

      const cards: NodeListOf<HTMLElement> =
        fixture.nativeElement.querySelectorAll('.list-item-card');
      expect(cards[0].querySelector('.new-item-pill')).toBeNull();
      expect(cards[1].querySelector('.new-item-pill')).toBeNull();
      expect(cards[2].querySelector('.new-item-pill')?.textContent?.trim()).toBe(
        'New',
      );
    });

    it('should show plural notice and New badges when multiple new items were added', () => {
      fixture.detectChanges();
      currentUserSubject.next(savedViewerUser);
      component.previousLastViewed = '2026-12-10T00:00:00.000Z';
      component.list = createList({
        items: [
          {
            name: 'New 1',
            url: '',
            purchased: false,
            details: '',
            addedAt: '2026-12-11T00:00:00.000Z',
          },
          {
            name: 'New 2',
            url: '',
            purchased: false,
            details: '',
            addedAt: '2026-12-12T00:00:00.000Z',
          },
        ],
      });
      component.loading = false;
      fixture.detectChanges();

      const notice: HTMLElement | null =
        fixture.nativeElement.querySelector('.new-items-notice');
      expect(notice).toBeTruthy();
      expect(notice!.textContent).toContain('2 items added since last viewed');
      expect(
        fixture.nativeElement.querySelectorAll('.new-item-pill').length,
      ).toBe(2);
    });

    it('should dismiss an item New badge when tapped while leaving other New badges visible', () => {
      dialogSpy.open.and.returnValue({
        afterClosed: () => of(false),
      } as any);

      fixture.detectChanges();
      currentUserSubject.next(savedViewerUser);
      component.previousLastViewed = '2026-12-10T00:00:00.000Z';
      component.list = createList({
        items: [
          {
            name: 'New 1',
            url: '',
            purchased: false,
            details: 'First',
            addedAt: '2026-12-11T00:00:00.000Z',
          },
          {
            name: 'New 2',
            url: '',
            purchased: false,
            details: 'Second',
            addedAt: '2026-12-12T00:00:00.000Z',
          },
        ],
      });
      component.loading = false;
      fixture.detectChanges();

      const cards: NodeListOf<HTMLElement> =
        fixture.nativeElement.querySelectorAll('.list-item-card');
      expect(cards[0].querySelector('.new-item-pill')).toBeTruthy();
      expect(cards[1].querySelector('.new-item-pill')).toBeTruthy();

      cards[0].click();
      fixture.detectChanges();

      expect(dialogSpy.open).toHaveBeenCalled();
      expect(cards[0].querySelector('.new-item-pill')).toBeNull();
      expect(cards[1].querySelector('.new-item-pill')?.textContent?.trim()).toBe(
        'New',
      );
    });

    it('should hide notice and New badges for the list owner, unsaved lists, and first visit', () => {
      fixture.detectChanges();
      currentUserSubject.next(ownerUser);
      component.previousLastViewed = '2026-12-10T00:00:00.000Z';
      component.list = createList({
        items: [
          {
            name: 'New Item',
            url: '',
            purchased: false,
            details: '',
            addedAt: '2026-12-12T00:00:00.000Z',
          },
        ],
      });
      component.loading = false;
      fixture.detectChanges();

      expect(
        fixture.nativeElement.querySelector('.new-items-notice'),
      ).toBeNull();
      expect(fixture.nativeElement.querySelector('.new-item-pill')).toBeNull();

      // Signed-in non-owner who has NOT saved the list
      currentUserSubject.next(otherUser);
      component.previousLastViewed = '2026-12-10T00:00:00.000Z';
      fixture.detectChanges();

      expect(
        fixture.nativeElement.querySelector('.new-items-notice'),
      ).toBeNull();
      expect(fixture.nativeElement.querySelector('.new-item-pill')).toBeNull();

      // Signed-out viewer
      currentUserSubject.next(null);
      component.previousLastViewed = '2026-12-10T00:00:00.000Z';
      fixture.detectChanges();

      expect(
        fixture.nativeElement.querySelector('.new-items-notice'),
      ).toBeNull();
      expect(fixture.nativeElement.querySelector('.new-item-pill')).toBeNull();

      // Saved viewer on first visit (previousLastViewed === null)
      currentUserSubject.next(savedViewerUser);
      component.previousLastViewed = null;
      fixture.detectChanges();

      expect(
        fixture.nativeElement.querySelector('.new-items-notice'),
      ).toBeNull();
      expect(fixture.nativeElement.querySelector('.new-item-pill')).toBeNull();
    });

    it('should capture previousLastViewed before addRecentList updates it on route load and clear badges when navigating back to the list', async () => {
      let storedLastViewed = '2026-12-10T00:00:00.000Z';
      const loadedList = createList({
        items: [
          {
            name: 'Older',
            url: '',
            purchased: false,
            details: '',
            addedAt: '2026-12-09T00:00:00.000Z',
          },
          {
            name: 'Freshly Added',
            url: '',
            purchased: false,
            details: '',
            addedAt: '2026-12-11T00:00:00.000Z',
          },
        ],
      });
      const otherList = createList({
        id: 'other-list',
        name: 'Other List',
        items: [],
      });
      firebaseSpy.getList.and.callFake(async (id: string) =>
        id === 'other-list' ? otherList : loadedList,
      );
      firebaseSpy.getListLastViewed.and.callFake(() => storedLastViewed);
      firebaseSpy.addRecentList.and.callFake(async () => {
        storedLastViewed = '2026-12-15T00:00:00.000Z';
      });

      currentUserSubject.next(savedViewerUser);
      fixture.detectChanges();
      paramMapSubject.next(convertToParamMap({ id: 'list-1' }));

      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 0));
      fixture.detectChanges();

      expect(component.previousLastViewed).toBe('2026-12-10T00:00:00.000Z');
      expect(component.newItemsCount).toBe(1);
      expect(storedLastViewed).toBe('2026-12-15T00:00:00.000Z');
      expect(
        fixture.nativeElement.querySelector('.new-items-notice')?.textContent,
      ).toContain('1 item added since last viewed');
      expect(
        fixture.nativeElement.querySelectorAll('.new-item-pill').length,
      ).toBe(1);

      // Navigate away to another list and then back to list-1
      paramMapSubject.next(convertToParamMap({ id: 'other-list' }));
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 0));

      paramMapSubject.next(convertToParamMap({ id: 'list-1' }));
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 0));
      fixture.detectChanges();

      expect(component.previousLastViewed).toBe('2026-12-15T00:00:00.000Z');
      expect(component.newItemsCount).toBe(0);
      expect(
        fixture.nativeElement.querySelector('.new-items-notice'),
      ).toBeNull();
      expect(fixture.nativeElement.querySelector('.new-item-pill')).toBeNull();
    });

    it('should not compute previousLastViewed or show highlights on route load for an unsaved list', async () => {
      const loadedList = createList({
        items: [
          {
            name: 'Freshly Added',
            url: '',
            purchased: false,
            details: '',
            addedAt: '2026-12-11T00:00:00.000Z',
          },
        ],
      });
      firebaseSpy.getList.and.resolveTo(loadedList);
      firebaseSpy.getListLastViewed.and.returnValue('2026-12-10T00:00:00.000Z');

      currentUserSubject.next(otherUser);
      fixture.detectChanges();
      paramMapSubject.next(convertToParamMap({ id: 'list-1' }));

      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 0));
      fixture.detectChanges();

      expect(component.previousLastViewed).toBeNull();
      expect(component.newItemsCount).toBe(0);
      expect(
        fixture.nativeElement.querySelector('.new-items-notice'),
      ).toBeNull();
      expect(fixture.nativeElement.querySelector('.new-item-pill')).toBeNull();
    });
  });
});
