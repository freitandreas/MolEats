import { callApi } from '../../data/api';
import { me, updateMe } from '../../data/session';
import { switchLanguage } from '../../i18n';
import type { Lang, Me } from '../../types';

/** Changes the app language; for signed-in users also the language of the emails they get. */
export async function setLanguage(l: Lang) {
  await switchLanguage(l);
  const m = me.value;
  if (m && m.lang !== l) {
    callApi<{ me: Me }>('profile.update', { lang: l })
      .then((res) => updateMe(res.me))
      .catch(() => {
        /* the next change retries; emails just keep the old language */
      });
  }
}
