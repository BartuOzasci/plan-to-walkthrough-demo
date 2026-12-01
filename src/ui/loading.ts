/**
 * Full-screen loading / error overlay.
 */
export class Loading {
  private readonly el: HTMLElement;
  private readonly text: HTMLElement;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'loading';
    this.el.innerHTML = '<div class="spinner"></div><div class="loading-text"></div>';
    this.text = this.el.querySelector('.loading-text') as HTMLElement;
    document.body.appendChild(this.el);
  }

  set(message: string): void {
    this.text.textContent = message;
  }

  error(message: string): void {
    this.el.classList.add('error');
    this.text.textContent = message;
  }

  done(): void {
    this.el.classList.add('fade');
    window.setTimeout(() => this.el.remove(), 450);
  }
}

/** Let the browser paint before a long synchronous step. */
/** Let the loading screen repaint. Falls back to a timer in background tabs (no rAF there). */
export const nextFrame = (): Promise<void> =>
  new Promise((resolve) => {
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      resolve();
    };
    requestAnimationFrame(finish);
    setTimeout(finish, 60);
  });
