import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RecentListComponent } from './recent-list.component';
import { List } from 'src/models/list';

describe('RecentListComponent', () => {
  let component: RecentListComponent;
  let fixture: ComponentFixture<RecentListComponent>;

  const sampleList: List = {
    id: 'list-1',
    name: 'Holiday Wishlist',
    creatorID: 'user-1',
    items: [
      { name: 'Book', url: '', purchased: false, details: '' },
      { name: 'Mug', url: '', purchased: false, details: '' },
    ],
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RecentListComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(RecentListComponent);
    component = fixture.componentInstance;
    component.list = sampleList;
    component.creator = 'Alice';
  });

  it('should create and hide badge when newItemCount is 0', () => {
    component.newItemCount = 0;
    fixture.detectChanges();

    expect(component).toBeTruthy();
    expect(
      fixture.nativeElement.querySelector('.new-items-badge'),
    ).toBeNull();
  });

  it('should display singular label for 1 newly added item', () => {
    component.newItemCount = 1;
    fixture.detectChanges();

    const badge: HTMLElement | null =
      fixture.nativeElement.querySelector('.new-items-badge');
    expect(badge).toBeTruthy();
    expect(badge!.textContent?.trim()).toBe('+1 new');
    expect(badge!.getAttribute('aria-label')).toBe(
      '1 item added since last viewed',
    );
    expect(badge!.getAttribute('title')).toBe('1 item added since last viewed');
  });

  it('should display plural label for multiple newly added items', () => {
    component.newItemCount = 3;
    fixture.detectChanges();

    const badge: HTMLElement | null =
      fixture.nativeElement.querySelector('.new-items-badge');
    expect(badge).toBeTruthy();
    expect(badge!.textContent?.trim()).toBe('+3 new');
    expect(badge!.getAttribute('aria-label')).toBe(
      '3 items added since last viewed',
    );
    expect(badge!.getAttribute('title')).toBe(
      '3 items added since last viewed',
    );
  });
});
