import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { StaticPageLayoutComponent } from '../shared/static-page-layout/static-page-layout.component';

@Component({
  selector: 'app-privacy',
  imports: [CommonModule, RouterModule, StaticPageLayoutComponent],
  templateUrl: './privacy.component.html',
  styleUrl: './privacy.component.css',
})
export class PrivacyComponent {
  readonly navLinks = [
    { label: 'App', route: '/' },
    { label: 'About', route: '/about' },
  ];
}
