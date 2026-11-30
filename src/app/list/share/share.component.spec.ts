import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Clipboard } from '@angular/cdk/clipboard';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';

import { ShareComponent } from './share.component';
import { FirebaseService } from 'src/services/firebase.service';
import { List } from 'src/models/list';

describe('ShareComponent', () => {
  let component: ShareComponent;
  let fixture: ComponentFixture<ShareComponent>;
  let firebaseSpy: jasmine.SpyObj<FirebaseService>;
  let clipboardSpy: jasmine.SpyObj<Clipboard>;
  let snackbarSpy: jasmine.SpyObj<MatSnackBar>;
  let mockList: List;

  beforeEach(async () => {
    mockList = {
      id: 'list-1',
      name: 'My Wishlist',
      creatorID: 'user-1',
      searchable: false,
    };

    firebaseSpy = jasmine.createSpyObj('FirebaseService', [
      'createAndAddShortUrl',
      'updateListSearchable',
    ]);
    firebaseSpy.createAndAddShortUrl.and.resolveTo('abc');
    clipboardSpy = jasmine.createSpyObj('Clipboard', ['copy']);
    snackbarSpy = jasmine.createSpyObj('MatSnackBar', ['open']);

    await TestBed.configureTestingModule({
      declarations: [ShareComponent],
      imports: [
        NoopAnimationsModule,
        MatDialogModule,
        MatFormFieldModule,
        MatInputModule,
        MatButtonModule,
        MatSlideToggleModule,
        MatSnackBarModule,
      ],
      providers: [
        {
          provide: MAT_DIALOG_DATA,
          useValue: { list: mockList, isOwner: true },
        },
        { provide: FirebaseService, useValue: firebaseSpy },
        { provide: Clipboard, useValue: clipboardSpy },
        { provide: MatSnackBar, useValue: snackbarSpy },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ShareComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should load shareUrl without automatically invoking navigator.share', async () => {
    const originalShareDescriptor = Object.getOwnPropertyDescriptor(
      navigator,
      'share',
    );
    const shareSpy = jasmine.createSpy('share').and.resolveTo();
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: shareSpy,
    });

    try {
      const localFixture = TestBed.createComponent(ShareComponent);
      const localComponent = localFixture.componentInstance;
      localFixture.detectChanges();
      await localFixture.whenStable();

      expect(localComponent.shareUrl).toBe('https://swishlist.cc/abc');
      expect(localComponent.loading).toBeFalse();
      expect(shareSpy).not.toHaveBeenCalled();
    } finally {
      if (originalShareDescriptor) {
        Object.defineProperty(navigator, 'share', originalShareDescriptor);
      } else {
        delete (navigator as any).share;
      }
    }
  });

  it('should invoke navigator.share from shareLink only when ready', async () => {
    const originalShareDescriptor = Object.getOwnPropertyDescriptor(
      navigator,
      'share',
    );
    const shareSpy = jasmine.createSpy('share').and.resolveTo();
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: shareSpy,
    });

    try {
      const localComponent = new ShareComponent(
        { list: mockList, isOwner: true },
        firebaseSpy,
        clipboardSpy,
        snackbarSpy,
      );
      localComponent.shareUrl = 'https://swishlist.cc/abc';
      localComponent.loading = true;

      await localComponent.shareLink();
      expect(shareSpy).not.toHaveBeenCalled();

      localComponent.loading = false;
      await localComponent.shareLink();
      expect(shareSpy).toHaveBeenCalledWith({
        title: 'Check out my list!',
        text: 'Here is a link to my list:',
        url: 'https://swishlist.cc/abc',
      });
    } finally {
      if (originalShareDescriptor) {
        Object.defineProperty(navigator, 'share', originalShareDescriptor);
      } else {
        delete (navigator as any).share;
      }
    }
  });

  it('should update searchable setting when toggled by owner', async () => {
    firebaseSpy.updateListSearchable.and.resolveTo(true);

    await component.toggleSearchable(true);

    expect(firebaseSpy.updateListSearchable).toHaveBeenCalledWith('list-1', true);
    expect(component.searchable).toBeTrue();
    expect(mockList.searchable).toBeTrue();
    expect(snackbarSpy.open).toHaveBeenCalled();
  });

  it('should revert searchable toggle if update fails', async () => {
    firebaseSpy.updateListSearchable.and.resolveTo(false);

    await component.toggleSearchable(true);

    expect(component.searchable).toBeFalse();
    expect(mockList.searchable).toBeFalse();
    expect(snackbarSpy.open).toHaveBeenCalled();
  });

  it('should ignore toggleSearchable when not owner', async () => {
    component.isOwner = false;

    await component.toggleSearchable(true);

    expect(firebaseSpy.updateListSearchable).not.toHaveBeenCalled();
    expect(component.searchable).toBeFalse();
  });

  it('should default searchable to true for legacy gift lists and false for general lists', () => {
    const legacyGift = new ShareComponent(
      { list: { id: 'g1', name: 'Birthday', creatorID: 'u1' }, isOwner: true },
      firebaseSpy,
      clipboardSpy,
      snackbarSpy,
    );
    expect(legacyGift.searchable).toBeTrue();

    const legacyGeneral = new ShareComponent(
      {
        list: { id: 'gen1', name: 'Groceries', type: 'general', creatorID: 'u1' },
        isOwner: true,
      },
      firebaseSpy,
      clipboardSpy,
      snackbarSpy,
    );
    expect(legacyGeneral.searchable).toBeFalse();
  });
});
