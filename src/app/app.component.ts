import { Component, ChangeDetectionStrategy } from '@angular/core';
import { DesktopComponent } from './components/desktop/desktop.component';
import { AutomationService } from './services/automation/automation.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [DesktopComponent],
  templateUrl: './app.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './app.component.css',
})
export class AppComponent {
  title = 'homepage';
  readonly automation: AutomationService;

  constructor(automation: AutomationService) {
    this.automation = automation;
  }
}
