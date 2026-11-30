import { CommonModule } from '@angular/common';
import { Component, Input } from '@angular/core';
import { RouterModule } from '@angular/router';

export interface StaticPageNavLink {
  label: string;
  route: string;
}

@Component({
  selector: 'app-static-page-layout',
  imports: [CommonModule, RouterModule],
  templateUrl: './static-page-layout.component.html',
  styleUrl: './static-page-layout.component.css',
})
export class StaticPageLayoutComponent {
  @Input() navLinks: StaticPageNavLink[] = [];
}
