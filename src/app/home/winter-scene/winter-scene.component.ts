import { Component, Input } from '@angular/core';

interface PeakSpec {
  left: number;
  width: number;
  height: number;
}

interface SlopeSpec {
  left: number;
  width: number;
  height: number;
  tone: 'back' | 'front';
}

interface PinePlacement {
  left: number;
  bottom: number;
  scale: number;
}

interface SnowflakeSpec {
  left: number;
  size: number;
  opacity: number;
  fallDuration: number;
  fallDelay: number;
  swayDuration: number;
  swayDelay: number;
  drift: number;
}

@Component({
  selector: 'app-winter-scene',
  templateUrl: './winter-scene.component.html',
  styleUrls: ['./winter-scene.component.css'],
  standalone: true,
})
export class WinterSceneComponent {
  @Input() scrollProgress: number = 0;
  @Input() animating: boolean = false;

  readonly peaks: readonly PeakSpec[] = [
    { left: -6, width: 38, height: 38 },
    { left: 16, width: 42, height: 45 },
    { left: 40, width: 38, height: 36 },
    { left: 58, width: 44, height: 46 },
    { left: 78, width: 34, height: 40 },
  ];

  readonly slopes: readonly SlopeSpec[] = [
    { left: -6, width: 42, height: 22, tone: 'back' },
    { left: 22, width: 40, height: 19, tone: 'front' },
    { left: 48, width: 42, height: 24, tone: 'back' },
    { left: 72, width: 36, height: 20, tone: 'front' },
  ];

  readonly midPines: readonly PinePlacement[] = [
    { left: 4, bottom: 9, scale: 0.9 },
    { left: 12, bottom: 12, scale: 0.72 },
    { left: 24, bottom: 8, scale: 1.0 },
    { left: 33, bottom: 11, scale: 0.78 },
    { left: 42, bottom: 9, scale: 0.92 },
    { left: 53, bottom: 11, scale: 0.8 },
    { left: 62, bottom: 8, scale: 0.98 },
    { left: 74, bottom: 12, scale: 0.75 },
    { left: 83, bottom: 9, scale: 0.94 },
    { left: 90, bottom: 13, scale: 0.74 },
    { left: 95, bottom: 8, scale: 0.88 },
  ];

  readonly forePines: readonly PinePlacement[] = [
    { left: 4, bottom: 3, scale: 1.05 },
    { left: 26, bottom: 4, scale: 0.9 },
    { left: 50, bottom: 3, scale: 1.1 },
    { left: 74, bottom: 4, scale: 0.92 },
    { left: 95, bottom: 3, scale: 1.05 },
  ];

  readonly snowflakes: readonly SnowflakeSpec[] = [
    { left: 4, size: 3.0, opacity: 0.75, fallDuration: 11, fallDelay: -2, swayDuration: 4.0, swayDelay: 0, drift: 22 },
    { left: 9, size: 2.2, opacity: 0.5, fallDuration: 15, fallDelay: -8, swayDuration: 4.6, swayDelay: -1, drift: 16 },
    { left: 15, size: 3.8, opacity: 0.8, fallDuration: 10, fallDelay: -5, swayDuration: 3.5, swayDelay: -0.5, drift: 26 },
    { left: 20, size: 2.6, opacity: 0.6, fallDuration: 13, fallDelay: -10, swayDuration: 4.2, swayDelay: -2, drift: 20 },
    { left: 26, size: 4.0, opacity: 0.85, fallDuration: 9.5, fallDelay: -3, swayDuration: 3.6, swayDelay: -1.5, drift: 28 },
    { left: 31, size: 2.4, opacity: 0.55, fallDuration: 14, fallDelay: -12, swayDuration: 4.8, swayDelay: -0.8, drift: 18 },
    { left: 37, size: 3.4, opacity: 0.75, fallDuration: 11, fallDelay: -1, swayDuration: 3.7, swayDelay: -2.2, drift: 24 },
    { left: 42, size: 2.0, opacity: 0.45, fallDuration: 16, fallDelay: -7, swayDuration: 5.0, swayDelay: -1.2, drift: 15 },
    { left: 48, size: 3.8, opacity: 0.8, fallDuration: 10, fallDelay: -6, swayDuration: 3.6, swayDelay: -0.4, drift: 26 },
    { left: 53, size: 2.8, opacity: 0.62, fallDuration: 12.5, fallDelay: -9, swayDuration: 4.3, swayDelay: -1.8, drift: 22 },
    { left: 59, size: 4.0, opacity: 0.82, fallDuration: 9.2, fallDelay: -4, swayDuration: 3.3, swayDelay: -0.9, drift: 28 },
    { left: 64, size: 2.4, opacity: 0.52, fallDuration: 14.5, fallDelay: -11, swayDuration: 4.6, swayDelay: -2.5, drift: 18 },
    { left: 70, size: 3.4, opacity: 0.72, fallDuration: 11.2, fallDelay: -2.5, swayDuration: 3.8, swayDelay: -0.7, drift: 24 },
    { left: 76, size: 3.8, opacity: 0.8, fallDuration: 9.8, fallDelay: -7.5, swayDuration: 3.4, swayDelay: -1.4, drift: 26 },
    { left: 81, size: 2.5, opacity: 0.56, fallDuration: 13.5, fallDelay: -5.5, swayDuration: 4.4, swayDelay: -2.1, drift: 19 },
    { left: 87, size: 3.2, opacity: 0.7, fallDuration: 12, fallDelay: -1.5, swayDuration: 3.9, swayDelay: -0.6, drift: 22 },
    { left: 92, size: 4.0, opacity: 0.82, fallDuration: 9.6, fallDelay: -6.5, swayDuration: 3.5, swayDelay: -1.9, drift: 27 },
    { left: 96, size: 2.4, opacity: 0.5, fallDuration: 15, fallDelay: -9.2, swayDuration: 4.5, swayDelay: -1.3, drift: 17 },
  ];

  get normalizedProgress(): number {
    const value = Number.isFinite(this.scrollProgress) ? this.scrollProgress / 2 : 0;
    return Math.min(1, Math.max(0, value));
  }

  private layerTransform(shiftVw: number): string {
    const offset = -(shiftVw * this.normalizedProgress);
    const rounded = Math.abs(offset) < 0.0001 ? 0 : Number(offset.toFixed(3));
    return `translate3d(${rounded}vw, 0, 0)`;
  }

  get farTransform(): string {
    return this.layerTransform(45);
  }

  get midTransform(): string {
    return this.layerTransform(95);
  }

  get foreTransform(): string {
    return this.layerTransform(130);
  }
}
