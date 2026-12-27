import { formatDate, plural, type CityData, type Day } from './data';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export interface Actions {
  build(input: string): void;
  replay(): void;
  share(): void;
  save(): void;
}

export class Ui {
  private readonly input = $<HTMLInputElement>('username');
  private readonly buildButton = $<HTMLButtonElement>('build');
  private readonly status = $('status');
  private readonly tooltip = $('tooltip');
  private readonly shareButton = $<HTMLButtonElement>('share');
  private shareTimer = 0;

  constructor(actions: Actions) {
    $('form').addEventListener('submit', (event) => {
      event.preventDefault();
      actions.build(this.input.value);
    });
    $('replay').addEventListener('click', actions.replay);
    $('save').addEventListener('click', actions.save);
    this.shareButton.addEventListener('click', actions.share);
    window.addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      if (event.target instanceof HTMLInputElement) return;
      const key = event.key.toLowerCase();
      if (key === 'h') document.body.classList.toggle('ui-hidden');
      if (key === 'r') actions.replay();
    });
  }

  setInput(user: string): void {
    this.input.value = user;
  }

  setLoading(user: string | null): void {
    this.buildButton.disabled = user !== null;
    this.buildButton.textContent = user === null ? 'Build city' : 'Building…';
    if (user !== null) this.setStatus(`Loading ${user}'s year…`);
  }

  setStatus(message: string, isError = false): void {
    this.status.textContent = message;
    this.status.classList.toggle('error', isError);
    this.input.setAttribute('aria-invalid', String(isError));
  }

  showCity({ user, stats }: CityData): void {
    $('who').textContent = user ? `@${user}, last 12 months` : 'Sample data, not a real profile';
    $('who').classList.toggle('sample', !user);
    $('total').textContent = stats.total.toLocaleString('en');
    $('busiest').textContent = stats.busiest
      ? `${stats.busiest.count.toLocaleString('en')} on ${formatDate(stats.busiest.date)}`
      : 'None yet';
    $('streak').textContent = plural(stats.longestStreak, 'day');
    this.shareButton.hidden = !user;
    document.title = user ? `${user}'s GitHub City` : 'GitHub City';
    this.input.blur(); // so H works right after building
  }

  flashShare(message: string): void {
    this.shareButton.textContent = message;
    clearTimeout(this.shareTimer);
    this.shareTimer = window.setTimeout(() => (this.shareButton.textContent = 'Copy link'), 2000);
  }

  showTooltip(day: Day | null, x = 0, y = 0): void {
    this.tooltip.hidden = !day;
    if (!day) return;
    const count = document.createElement('strong');
    count.textContent = day.count ? plural(day.count, 'contribution') : 'No contributions';
    this.tooltip.replaceChildren(count, formatDate(day.date, true));
    const { offsetWidth: w, offsetHeight: h } = this.tooltip;
    const left = Math.min(Math.max(8, x - w / 2), window.innerWidth - w - 8);
    const top = y - h - 16 < 8 ? y + 22 : y - h - 16;
    this.tooltip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }
}
