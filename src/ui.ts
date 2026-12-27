import type { Activity } from './activity';
import { formatDate, plural, type CityData } from './data';
import type { Label } from './fleet';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export interface Actions {
  build(input: string): void;
  replay(): void;
  fly(): void;
  /** returns whether motion is now paused */
  togglePause(): boolean;
  share(): void;
  save(): void;
}

export function describe(user: string | null): string {
  return user ? `@${user}, last 12 months` : 'Sample data, not a real profile';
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
    const pause = $('pause');
    const togglePause = () => {
      const paused = actions.togglePause();
      pause.textContent = paused ? 'Play' : 'Pause';
    };
    pause.addEventListener('click', togglePause);
    $('fly').addEventListener('click', actions.fly);
    $('save').addEventListener('click', actions.save);
    this.shareButton.addEventListener('click', actions.share);
    window.addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
      if (event.target instanceof HTMLInputElement) return;
      const key = event.key.toLowerCase();
      if (key === 'h') document.body.classList.toggle('ui-hidden');
      if (key === 'r') actions.replay();
      if (key === 'f') actions.fly();
      if (key === 'p') togglePause();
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
    $('who').textContent = describe(user);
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

  /** Counts up while the city rises; `date` is null once it is complete. */
  showTally(count: number, date: string | null, who: string): void {
    $('total').textContent = count.toLocaleString('en');
    $('who').textContent = date ? formatDate(date) : who;
  }

  showActivity(activity: Activity | null): void {
    const set = (id: string, value: number | null | undefined) => {
      $(id).parentElement!.hidden = !value;
      $(id).textContent = (value ?? 0).toLocaleString('en');
    };
    set('pulls', activity?.pulls?.total);
    set('repos', activity?.repos?.length);
  }

  flashShare(message: string): void {
    this.shareButton.textContent = message;
    clearTimeout(this.shareTimer);
    this.shareTimer = window.setTimeout(() => (this.shareButton.textContent = 'Copy link'), 2000);
  }

  showTooltip(label: Label | null, x = 0, y = 0): void {
    this.tooltip.hidden = !label;
    if (!label) return;
    const title = document.createElement('strong');
    title.textContent = label.title;
    this.tooltip.replaceChildren(title, label.detail);
    const { offsetWidth: w, offsetHeight: h } = this.tooltip;
    const left = Math.min(Math.max(8, x - w / 2), window.innerWidth - w - 8);
    const top = y - h - 16 < 8 ? y + 22 : y - h - 16;
    this.tooltip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }
}
