import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { StaticPageLayoutComponent } from '../shared/static-page-layout/static-page-layout.component';

@Component({
  selector: 'app-about',
  imports: [CommonModule, RouterModule, StaticPageLayoutComponent],
  templateUrl: './about.component.html',
  styleUrl: './about.component.css',
})
export class AboutComponent {
  readonly navLinks = [
    { label: 'App', route: '/' },
    { label: 'Privacy Policy', route: '/privacy' },
  ];
}
