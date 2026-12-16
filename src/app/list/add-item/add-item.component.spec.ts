import { NO_ERRORS_SCHEMA } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';

import { AddItemComponent } from './add-item.component';
import { FirebaseService } from 'src/services/firebase.service';
import { List } from 'src/models/list';
import { Item } from 'src/models/item';

describe('AddItemComponent', () => {
  let dialogRefSpy: jasmine.SpyObj<MatDialogRef<AddItemComponent>>;
  let snackbarSpy: jasmine.SpyObj<MatSnackBar>;
  let firebaseSpy: jasmine.SpyObj<FirebaseService>;
  let activeFixture: ComponentFixture<AddItemComponent> | null = null;

  function setup(data: { list: List; item?: Item; newItem: boolean }) {
    dialogRefSpy = jasmine.createSpyObj('MatDialogRef', ['close']);
    snackbarSpy = jasmine.createSpyObj('MatSnackBar', ['open']);
    firebaseSpy = jasmine.createSpyObj('FirebaseService', [
      'isAmazonUrl',
      'getAmazonLinks',
    ]);
    firebaseSpy.isAmazonUrl.and.returnValue(false);

    TestBed.configureTestingModule({
      declarations: [AddItemComponent],
      imports: [CommonModule, FormsModule],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: dialogRefSpy },
        { provide: MatSnackBar, useValue: snackbarSpy },
        { provide: FirebaseService, useValue: firebaseSpy },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    });

    const fixture = TestBed.createComponent(AddItemComponent);
    activeFixture = fixture;
    fixture.detectChanges();
    return { fixture, component: fixture.componentInstance };
  }

  afterEach(() => {
    activeFixture?.destroy();
    activeFixture = null;
    TestBed.resetTestingModule();
  });

  it('should stamp addedAt and initialize list.items when adding a new item', async () => {
    const list: List = { id: 'l1', name: 'Birthday', creatorID: 'u1' };
    const { component } = setup({ list, newItem: true });

    component.name = 'Headphones';
    component.url = 'https://example.com/headphones';
    component.details = 'Black';

    await component.addItem();

    expect(list.items?.length).toBe(1);
    const added = list.items![0];
    expect(added.name).toBe('Headphones');
    expect(added.addedAt).toBeTruthy();
    expect(Number.isNaN(Date.parse(added.addedAt!))).toBeFalse();
    expect(dialogRefSpy.close).toHaveBeenCalledWith(true);
  });

  it('should stamp a fresh addedAt when creating a new item pre-filled from an existing item', async () => {
    const list: List = {
      id: 'l1',
      name: 'Birthday',
      creatorID: 'u1',
      items: [],
    };
    const templateItem: Item = {
      name: 'Board Game',
      url: 'https://example.com/game',
      purchased: true,
      details: 'Deluxe',
      addedAt: '2025-01-01T00:00:00.000Z',
    };
    const { component } = setup({ list, item: templateItem, newItem: true });

    await component.addItem();

    expect(list.items?.length).toBe(1);
    expect(list.items![0].addedAt).toBeTruthy();
    expect(list.items![0].addedAt).not.toBe('2025-01-01T00:00:00.000Z');
  });

  it('should preserve existing addedAt (and keep undefined for legacy items) when editing an item', async () => {
    const existingWithTimestamp: Item = {
      name: 'Old Name',
      url: '',
      purchased: false,
      details: '',
      addedAt: '2026-11-01T12:00:00.000Z',
    };
    const list: List = {
      id: 'l1',
      name: 'Birthday',
      creatorID: 'u1',
      items: [existingWithTimestamp],
    };
    const { component } = setup({
      list,
      item: existingWithTimestamp,
      newItem: false,
    });

    component.name = 'Updated Name';
    await component.addItem();

    expect(existingWithTimestamp.name).toBe('Updated Name');
    expect(existingWithTimestamp.addedAt).toBe('2026-11-01T12:00:00.000Z');

    TestBed.resetTestingModule();

    const legacyItem: Item = {
      name: 'Legacy',
      url: '',
      purchased: false,
      details: '',
    };
    const { component: legacyComp } = setup({
      list: { id: 'l2', name: 'Legacy List', creatorID: 'u1', items: [legacyItem] },
      item: legacyItem,
      newItem: false,
    });
    legacyComp.name = 'Legacy Edited';
    await legacyComp.addItem();

    expect(legacyItem.addedAt).toBeUndefined();
  });
});
