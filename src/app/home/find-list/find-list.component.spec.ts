import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router } from '@angular/router';

import { FindListComponent } from './find-list.component';
import { FirebaseService } from 'src/services/firebase.service';
import { SearchableListResult } from 'src/models/list';

describe('FindListComponent', () => {
  let component: FindListComponent;
  let fixture: ComponentFixture<FindListComponent>;
  let firebaseSpy: jasmine.SpyObj<FirebaseService>;
  let routerSpy: jasmine.SpyObj<Router>;
  let dialogRefSpy: jasmine.SpyObj<MatDialogRef<FindListComponent>>;

  beforeEach(async () => {
    firebaseSpy = jasmine.createSpyObj('FirebaseService', ['searchListsByEmail']);
    routerSpy = jasmine.createSpyObj('Router', ['navigate']);
    dialogRefSpy = jasmine.createSpyObj('MatDialogRef', ['close']);

    await TestBed.configureTestingModule({
      declarations: [FindListComponent],
      imports: [
        FormsModule,
        NoopAnimationsModule,
        MatDialogModule,
        MatFormFieldModule,
        MatInputModule,
        MatButtonModule,
        MatProgressSpinnerModule,
      ],
      providers: [
        { provide: FirebaseService, useValue: firebaseSpy },
        { provide: Router, useValue: routerSpy },
        { provide: MatDialogRef, useValue: dialogRefSpy },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(FindListComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should reject invalid email addresses without calling Firebase', async () => {
    component.email = 'not-an-email';
    await component.search();

    expect(firebaseSpy.searchListsByEmail).not.toHaveBeenCalled();
    expect(component.errorMessage).toContain('valid email');
    expect(component.hasSearched).toBeFalse();
  });

  it('should clear prior results when submitting an invalid email and keep them cleared on edit', async () => {
    const mockResults: SearchableListResult[] = [
      {
        id: 'list-1',
        name: 'Birthday Wishlist',
        type: 'gift',
        creatorName: 'Alice',
      },
    ];
    firebaseSpy.searchListsByEmail.and.resolveTo(mockResults);

    component.email = 'alice@example.com';
    await component.search();
    expect(component.hasSearched).toBeTrue();
    expect(component.results).toEqual(mockResults);

    component.email = 'invalid-email';
    await component.search();

    expect(component.errorMessage).toContain('valid email');
    expect(component.hasSearched).toBeFalse();
    expect(component.results).toEqual([]);

    component.email = 'invalid-email@';
    component.onEmailChange();

    expect(component.errorMessage).toBe('');
    expect(component.hasSearched).toBeFalse();
    expect(component.results).toEqual([]);
  });

  it('should search by exact email and display returned lists', async () => {
    const mockResults: SearchableListResult[] = [
      {
        id: 'list-1',
        name: 'Birthday Wishlist',
        type: 'gift',
        creatorName: 'Alice',
      },
    ];
    firebaseSpy.searchListsByEmail.and.resolveTo(mockResults);

    component.email = '  alice@example.com  ';
    await component.search();

    expect(firebaseSpy.searchListsByEmail).toHaveBeenCalledWith(
      'alice@example.com',
    );
    expect(component.hasSearched).toBeTrue();
    expect(component.results).toEqual(mockResults);
    expect(component.errorMessage).toBe('');
  });

  it('should show rate-limit message on resource-exhausted error', async () => {
    firebaseSpy.searchListsByEmail.and.rejectWith({
      code: 'functions/resource-exhausted',
    });

    component.email = 'alice@example.com';
    await component.search();

    expect(component.errorMessage).toContain('Too many searches');
    expect(component.results).toEqual([]);
  });

  it('should close dialog and navigate when opening a result', () => {
    const item: SearchableListResult = {
      id: 'list-42',
      name: 'Holiday',
      type: 'gift',
      creatorName: 'Bob',
    };

    component.openList(item);

    expect(dialogRefSpy.close).toHaveBeenCalled();
    expect(routerSpy.navigate).toHaveBeenCalledWith(['/list', 'list-42']);
  });
});
