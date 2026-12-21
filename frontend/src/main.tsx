import './trustedTypes';
import { render } from 'preact';
import './styles.css';
import { initErrorReports } from './data/errorReport';
import { startSync } from './data/sync';
import { i18nReady, t } from './i18n';
import { initPwa } from './pwa';
import { App } from './ui/App';

// Refuse to run inside a frame (GitHub Pages can't send X-Frame-Options / frame-ancestors).
if (window.top !== window.self) {
  void i18nReady.then(() => {
    document.body.textContent = t('frame.blocked');
  });
} else {
  initErrorReports();
  void startSync(); // the sync request goes out before the messages load and the first render
  void i18nReady.then(() => {
    render(<App />, document.getElementById('app')!);
    void initPwa();
  });
}
