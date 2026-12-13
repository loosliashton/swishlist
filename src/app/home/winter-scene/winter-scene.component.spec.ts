import { ComponentFixture, TestBed } from '@angular/core/testing';

import { WinterSceneComponent } from './winter-scene.component';

describe('WinterSceneComponent', () => {
  let component: WinterSceneComponent;
  let fixture: ComponentFixture<WinterSceneComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [WinterSceneComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(WinterSceneComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should render triangular peaks, slopes, trees, and snowflakes without img or svg elements', () => {
    const el: HTMLElement = fixture.nativeElement;

    expect(el.querySelectorAll('.peak').length).toBe(component.peaks.length);
    expect(el.querySelectorAll('.slope').length).toBe(component.slopes.length);
    expect(el.querySelectorAll('.pine-mid').length).toBe(
      component.midPines.length,
    );
    expect(el.querySelectorAll('.pine-fore').length).toBe(
      component.forePines.length,
    );
    expect(el.querySelectorAll('.winter-flake').length).toBe(
      component.snowflakes.length,
    );
    expect(el.querySelectorAll('img').length).toBe(0);
    expect(el.querySelectorAll('svg').length).toBe(0);
  });

  it('should clamp normalizedProgress between 0 and 1 across pane range 0..2', () => {
    component.scrollProgress = -1;
    expect(component.normalizedProgress).toBe(0);

    component.scrollProgress = 0;
    expect(component.normalizedProgress).toBe(0);

    component.scrollProgress = 1;
    expect(component.normalizedProgress).toBe(0.5);

    component.scrollProgress = 2;
    expect(component.normalizedProgress).toBe(1);

    component.scrollProgress = 5;
    expect(component.normalizedProgress).toBe(1);
  });

  it('should update parallax transforms with increasing horizontal travel from far to foreground', () => {
    component.scrollProgress = 0;
    fixture.detectChanges();
    expect(component.farTransform).toBe('translate3d(0vw, 0, 0)');
    expect(component.midTransform).toBe('translate3d(0vw, 0, 0)');
    expect(component.foreTransform).toBe('translate3d(0vw, 0, 0)');

    component.scrollProgress = 1;
    fixture.detectChanges();
    expect(component.farTransform).toBe('translate3d(-22.5vw, 0, 0)');
    expect(component.midTransform).toBe('translate3d(-47.5vw, 0, 0)');
    expect(component.foreTransform).toBe('translate3d(-65vw, 0, 0)');

    component.scrollProgress = 2;
    fixture.detectChanges();
    expect(component.farTransform).toBe('translate3d(-45vw, 0, 0)');
    expect(component.midTransform).toBe('translate3d(-95vw, 0, 0)');
    expect(component.foreTransform).toBe('translate3d(-130vw, 0, 0)');

    const el: HTMLElement = fixture.nativeElement;
    expect(
      (el.querySelector('.layer-mid') as HTMLElement).style.transform,
    ).toContain('-95vw');
  });

  it('should toggle the animating class when animating changes', () => {
    const el: HTMLElement = fixture.nativeElement;
    const root = el.querySelector('.winter-scene') as HTMLElement;
    expect(root.classList.contains('animating')).toBeFalse();

    fixture.componentRef.setInput('animating', true);
    fixture.detectChanges();
    expect(root.classList.contains('animating')).toBeTrue();

    fixture.componentRef.setInput('animating', false);
    fixture.detectChanges();
    expect(root.classList.contains('animating')).toBeFalse();
  });
});
