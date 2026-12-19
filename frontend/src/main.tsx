import { render } from 'preact';
import './styles.css';
import { startSync } from './data/sync';
import { t } from './i18n';
import { initPwa } from './pwa';
import { App } from './ui/App';

// Refuse to run inside a frame (GitHub Pages can't send X-Frame-Options / frame-ancestors).
if (window.top !== window.self) {
  document.body.textContent = t('frame.blocked');
} else {
  void startSync(); // the sync request goes out before the first render
  render(<App />, document.getElementById('app')!);
  void initPwa();
}
