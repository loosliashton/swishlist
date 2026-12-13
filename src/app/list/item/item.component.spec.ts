import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule } from '@angular/material/menu';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { of } from 'rxjs';

import { ItemComponent } from './item.component';
import { RecentListsModalComponent } from './recent-lists-modal/recent-lists-modal.component';
import { RecentListsModalFunctionality } from './recent-lists-modal/recent-lists-modal-functionality.enum';
import { RevealPurchaseComponent } from './reveal-purchase/reveal-purchase.component';

describe('ItemComponent', () => {
  let dialogSpy: jasmine.SpyObj<MatDialog>;
  let dialogRefSpy: jasmine.SpyObj<MatDialogRef<ItemComponent>>;
  let activeFixture: ComponentFixture<ItemComponent> | null = null;

  function createComponent(
    dataOverrides: Record<string, any> = {},
    dialogResult: any = undefined,
  ) {
    dialogSpy = jasmine.createSpyObj('MatDialog', ['open']);
    dialogSpy.open.and.returnValue({
      afterClosed: () => of(dialogResult),
    } as any);
    dialogRefSpy = jasmine.createSpyObj('MatDialogRef', ['close']);
    const data = {
      item: {
        name: 'Board Game',
        url: '',
        purchased: false,
        details: '',
      },
      listId: 'list-1',
      itemIndex: 0,
      spoilers: false,
      isGeneralList: false,
      isOwner: true,
      ...dataOverrides,
    };

    TestBed.configureTestingModule({
      declarations: [ItemComponent],
      imports: [
        NoopAnimationsModule,
        MatDialogModule,
        MatButtonModule,
        MatMenuModule,
      ],
      providers: [
        { provide: MatDialogRef, useValue: dialogRefSpy },
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialog, useValue: dialogSpy },
      ],
    });

    const fixture: ComponentFixture<ItemComponent> =
      TestBed.createComponent(ItemComponent);
    activeFixture = fixture;
    fixture.detectChanges();
    return { fixture, component: fixture.componentInstance, data };
  }

  afterEach(() => {
    activeFixture?.destroy();
    activeFixture = null;
    TestBed.resetTestingModule();
  });

  it('should render 3-dot menu button for owner on a gift list with Copy to list and RevealPurchaseComponent options', () => {
    const { fixture, data } = createComponent({
      isOwner: true,
      isGeneralList: false,
    });

    const moreBtn: HTMLButtonElement | null =
      fixture.nativeElement.querySelector('.more-options-btn');
    expect(moreBtn).toBeTruthy();

    moreBtn!.click();
    fixture.detectChanges();

    const copyItem: HTMLButtonElement | null =
      document.querySelector('.copy-menu-item');
    expect(copyItem).toBeTruthy();
    expect(copyItem?.textContent).toContain('Copy to list');

    const menuItem: HTMLButtonElement | null =
      document.querySelector('.reveal-menu-item');
    expect(menuItem).toBeTruthy();
    expect(menuItem?.textContent).toContain(
      'Check availability (buying myself)',
    );

    menuItem!.click();

    expect(dialogSpy.open).toHaveBeenCalledWith(RevealPurchaseComponent, {
      data: {
        item: data.item,
        listId: 'list-1',
        itemIndex: 0,
      },
      width: '90vw',
      maxWidth: '420px',
    });
    expect(
      fixture.nativeElement.querySelector('.item-actions .fa-copy'),
    ).toBeNull();
    expect(dialogRefSpy.close).not.toHaveBeenCalled();
  });

  it('should open RecentListsModalComponent from 3-dot menu Copy to list item and emit copiedListEvent', () => {
    const { fixture, component, data } = createComponent(
      { isOwner: false, isGeneralList: false },
      'target-list-1',
    );
    const copiedSpy = jasmine.createSpy('copiedListEvent');
    component.copiedListEvent.subscribe(copiedSpy);

    expect(
      fixture.nativeElement.querySelector('[aria-label="Copy To List"]'),
    ).toBeNull();
    expect(fixture.nativeElement.querySelector('.fa-copy')).toBeNull();

    const moreBtn: HTMLButtonElement | null =
      fixture.nativeElement.querySelector('.more-options-btn');
    expect(moreBtn).toBeTruthy();

    moreBtn!.click();
    fixture.detectChanges();

    const copyItem: HTMLButtonElement | null =
      document.querySelector('.copy-menu-item');
    expect(copyItem).toBeTruthy();

    copyItem!.click();

    expect(dialogSpy.open).toHaveBeenCalledWith(RecentListsModalComponent, {
      data: {
        item: data.item,
        functionality: RecentListsModalFunctionality.CopyItemToList,
      },
      width: '600px',
    });
    expect(copiedSpy).toHaveBeenCalledWith('target-list-1');
    expect(dialogRefSpy.close).not.toHaveBeenCalled();
  });

  it('should emit removeItemEvent and close dialog when user chooses to remove item', () => {
    const { component } = createComponent(
      { isOwner: true, isGeneralList: false },
      'remove',
    );
    const removeSpy = jasmine.createSpy('removeItemEvent');
    component.removeItemEvent.subscribe(removeSpy);

    component.openRevealPurchaseModal();

    expect(removeSpy).toHaveBeenCalledTimes(1);
    expect(dialogRefSpy.close).toHaveBeenCalledTimes(1);
  });

  it('should render 3-dot menu button with Copy to list but hide availability check and Delete for non-owners', () => {
    const { fixture } = createComponent({
      isOwner: false,
      isGeneralList: false,
    });

    const moreBtn: HTMLButtonElement | null =
      fixture.nativeElement.querySelector('.more-options-btn');
    expect(moreBtn).toBeTruthy();

    moreBtn!.click();
    fixture.detectChanges();

    expect(document.querySelector('.copy-menu-item')).toBeTruthy();
    expect(document.querySelector('.reveal-menu-item')).toBeNull();
    expect(document.querySelector('.delete-menu-item')).toBeNull();
  });

  it('should render 3-dot menu button with Copy to list and Delete, and hide availability check on general lists for owners', () => {
    const { fixture } = createComponent({
      isOwner: true,
      isGeneralList: true,
    });

    const moreBtn: HTMLButtonElement | null =
      fixture.nativeElement.querySelector('.more-options-btn');
    expect(moreBtn).toBeTruthy();

    moreBtn!.click();
    fixture.detectChanges();

    expect(document.querySelector('.copy-menu-item')).toBeTruthy();
    expect(document.querySelector('.reveal-menu-item')).toBeNull();
    const deleteItem: HTMLButtonElement | null =
      document.querySelector('.delete-menu-item');
    expect(deleteItem).toBeTruthy();
    expect(deleteItem?.textContent).toContain('Delete');
  });

  it('should emit deleteItemEvent and close dialog when owner clicks Delete in 3-dot menu', () => {
    const { fixture, component } = createComponent({
      isOwner: true,
      isGeneralList: false,
    });
    const deleteSpy = jasmine.createSpy('deleteItemEvent');
    component.deleteItemEvent.subscribe(deleteSpy);

    const moreBtn: HTMLButtonElement | null =
      fixture.nativeElement.querySelector('.more-options-btn');
    moreBtn!.click();
    fixture.detectChanges();

    const deleteItem: HTMLButtonElement | null =
      document.querySelector('.delete-menu-item');
    expect(deleteItem).toBeTruthy();
    deleteItem!.click();

    expect(deleteSpy).toHaveBeenCalledTimes(1);
    expect(dialogRefSpy.close).toHaveBeenCalledTimes(1);
  });

  it('should omit footer actions container when no primary or secondary actions apply', () => {
    const { fixture } = createComponent({
      isOwner: false,
      isGeneralList: false,
      spoilers: false,
    });

    expect(fixture.nativeElement.querySelector('.item-actions')).toBeNull();
  });

  it('should render primary action without empty secondary-actions wrapper when only spoilers apply', () => {
    const { fixture } = createComponent({
      isOwner: false,
      isGeneralList: false,
      spoilers: true,
    });

    expect(fixture.nativeElement.querySelector('.item-actions')).toBeTruthy();
    expect(
      fixture.nativeElement.querySelector('.primary-action-btn'),
    ).toBeTruthy();
    expect(
      fixture.nativeElement.querySelector('.secondary-actions'),
    ).toBeNull();
  });

  it('should render footer actions when camelUrl is set even for non-owners without spoilers', () => {
    const { fixture } = createComponent({
      isOwner: false,
      isGeneralList: false,
      spoilers: false,
      item: {
        name: 'Board Game',
        url: 'https://www.amazon.com/dp/B001',
        camelUrl: 'https://camelcamelcamel.com/product/B001',
        purchased: false,
        details: '',
      },
    });

    expect(fixture.nativeElement.querySelector('.item-actions')).toBeTruthy();
    expect(
      fixture.nativeElement.querySelector('.secondary-actions'),
    ).toBeTruthy();
  });

  it('should render item favicon when item has a valid URL and hide it on error', () => {
    const { fixture } = createComponent({
      item: {
        name: 'Board Game',
        url: 'https://a.co/d/example',
        affiliateUrl:
          'https://www.amazon.com/dp/B001/ref=nosim?tag=swishlist0c-20',
        purchased: false,
        details: '',
      },
    });

    const favicon = fixture.nativeElement.querySelector(
      'img.item-favicon',
    ) as HTMLImageElement | null;
    expect(favicon).toBeTruthy();
    expect(favicon!.src).toBe(
      'https://www.google.com/s2/favicons?domain=www.amazon.com&sz=64',
    );

    favicon!.dispatchEvent(new Event('error'));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('img.item-favicon')).toBeNull();
  });

  it('should not render item favicon when item has no URL', () => {
    const { fixture } = createComponent({
      item: {
        name: 'Board Game',
        url: '',
        purchased: false,
        details: '',
      },
    });

    expect(fixture.nativeElement.querySelector('img.item-favicon')).toBeNull();
  });
});
