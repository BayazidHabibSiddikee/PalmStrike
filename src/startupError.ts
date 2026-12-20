export interface StartupFailureCopy {
  title: string;
  body: string;
}

export function describeStartupFailure(error: unknown): StartupFailureCopy {
  const detail = error instanceof Error ? error.message : String(error ?? '');
  if (/webgl|renderer|graphics context/i.test(detail)) {
    return {
      title: 'The 3D arena could not start',
      body: 'PalmStrike needs WebGL 2. Turn on browser hardware acceleration or update your graphics driver, then reload the game.',
    };
  }
  return {
    title: 'PalmStrike could not finish starting',
    body: 'A game component failed to load. Check your connection and reload the page to try again.',
  };
}

export function showStartupFailure(root: HTMLElement, error: unknown): void {
  const copy = describeStartupFailure(error);
  const panel = document.createElement('main');
  panel.className = 'ps-startup-error';
  panel.setAttribute('role', 'alert');

  const brand = document.createElement('p');
  brand.className = 'ps-startup-error-brand';
  brand.textContent = 'PALMSTRIKE';

  const heading = document.createElement('h1');
  heading.textContent = copy.title;

  const body = document.createElement('p');
  body.textContent = copy.body;

  const reload = document.createElement('button');
  reload.type = 'button';
  reload.className = 'ps-startup-error-reload';
  reload.textContent = 'Reload game';
  reload.addEventListener('click', () => window.location.reload());

  panel.append(brand, heading, body, reload);
  root.replaceChildren(panel);
}
