import { useEffect, useState } from 'preact/hooks';
import { deviceSync, deviceSyncStatus, keepQuestion, setDeviceSync } from '../../data/deviceSettings';
import { devices, refreshDevices, renameDevice, signOutDevice, stopDeviceSync, syncDevices, type DeviceView } from '../../data/deviceSync';
import { errorText } from '../../errors';
import { formatDate, formatRelative, t, tn } from '../../i18n';
import type { MessageKey } from '../../i18n/en';
import { Sheet } from '../common';
import { FeedbackLink } from '../feedback';
import { Icon } from '../icons';
import { showNotice } from '../notice';

const isPhone = (name: string) => /iPhone|Android|iPad|Phone|Handy/i.test(name);

/** Profile → Devices: where the member is signed in, and the sync of week plan, shopping list and pantry. */
export function DevicesSection() {
  const list = devices.value;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const settings = deviceSync.value;
  const status = deviceSyncStatus.value;

  useEffect(() => {
    // the full exchange also registers this device; without sync just the list
    const load = settings.enabled ? syncDevices() : refreshDevices().then(() => {});
    load.catch((e) => setError(errorText(e)));
  }, []);
  useEffect(() => {
    if (status.state === 'error' && status.error) setError(status.error);
    else if (status.state === 'idle') setError('');
  }, [status.state]);

  async function signOut(d: DeviceView) {
    if (!confirm(t('devices.signOutConfirm', { name: d.name || t('devices.unnamed') }))) return;
    setBusy(d.id);
    try {
      await signOutDevice(d.id);
      showNotice(t('devices.signedOut'));
    } catch (e) {
      showNotice(errorText(e), 'error');
    } finally {
      setBusy('');
    }
  }

  const others = (list ?? []).filter((d) => !d.current);
  return (
    <section class="detail-section devices">
      <h2>{t('devices.title')}</h2>
      <p class="muted">{t('devices.intro')}</p>
      {error && (
        <p class="form-error" role="alert">
          {error}
        </p>
      )}
      {!list && !error && <p class="muted">{t('common.loading')}</p>}
      {list && (
        <ul class="device-list">
          {[...list.filter((d) => d.current), ...others].map((d) => (
            <DeviceRow key={d.id} d={d} busy={busy === d.id} onSignOut={() => void signOut(d)} />
          ))}
        </ul>
      )}
      {list && !others.length && <p class="muted small">{t('devices.onlyThis')}</p>}

      <h3 class="sub-head">{t('devices.syncTitle')}</h3>
      <label class="check">
        <input
          type="checkbox"
          checked={settings.enabled}
          onChange={(e) => {
            const on = e.currentTarget.checked;
            setDeviceSync({ enabled: on });
            if (!on) stopDeviceSync().catch((err) => setError(errorText(err)));
          }}
        />
        <span>{t('devices.syncOn')}</span>
      </label>
      <p class="muted small">{t('devices.syncHow')}</p>
      {settings.enabled && (
        <>
          <p class="sync-line">
            <span class="muted">
              {status.state === 'syncing'
                ? t('sync.syncing')
                : status.peers
                  ? `${tn('kitchen.syncedWith', status.peers)}${status.at ? ` · ${formatRelative(status.at)}` : ''}`
                  : t('kitchen.noPeers')}
            </span>
            <button type="button" class="icon-btn" aria-label={t('devices.syncNow')} disabled={status.state === 'syncing'} onClick={() => void syncDevices()}>
              <Icon name="refresh" size={18} />
            </button>
          </p>
          <div class="field">
            <span>{t('devices.keepTitle')}</span>
            <div class="segmented" role="group" aria-label={t('devices.keepTitle')}>
              {(['yes', 'no', 'ask'] as const).map((k) => (
                <button key={k} type="button" class={settings.keep === k ? 'active' : ''} aria-pressed={settings.keep === k} onClick={() => setDeviceSync({ keep: k })}>
                  {t(`devices.keep.${k}` as MessageKey)}
                </button>
              ))}
            </div>
            <small class="muted">{t('devices.keepHint')}</small>
          </div>
        </>
      )}
      <FeedbackLink area="devices" />
    </section>
  );
}

function DeviceRow({ d, busy, onSignOut }: { d: DeviceView; busy: boolean; onSignOut: () => void }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(d.name);
  const [saving, setSaving] = useState(false);

  async function save(e: Event) {
    e.preventDefault();
    setSaving(true);
    try {
      await renameDevice(d.id, name.trim());
      setEditing(false);
    } catch (err) {
      showNotice(errorText(err), 'error');
    } finally {
      setSaving(false);
    }
  }

  const seen = Date.parse(d.lastSeen);
  return (
    <li class="device-row">
      <span class="device-icon" aria-hidden="true">
        <Icon name={isPhone(d.name) ? 'device' : 'laptop'} size={22} />
      </span>
      <div class="device-main">
        {editing ? (
          <form class="field-row" onSubmit={(e) => void save(e)}>
            <input type="text" value={name} maxLength={40} aria-label={t('devices.name')} onInput={(e) => setName(e.currentTarget.value)} />
            <button type="submit" class="btn btn-sm btn-primary" disabled={saving}>
              {t('profile.save')}
            </button>
          </form>
        ) : (
          <strong>
            {d.name || t('devices.unnamed')}
            {d.current && <span class="chip chip-sm">{t('devices.this')}</span>}
          </strong>
        )}
        <small class="muted">
          {d.current || d.online ? t('devices.activeNow') : t('devices.lastActive', { when: formatRelative(seen) })} · {t('devices.since', { date: formatDate(d.createdAt) })}
          {!d.key && !d.current ? ` · ${t('devices.noSync')}` : ''}
        </small>
      </div>
      <div class="device-actions">
        {!editing && (
          <button type="button" class="icon-btn" onClick={() => setEditing(true)} aria-label={t('devices.rename')}>
            <Icon name="edit" size={18} />
          </button>
        )}
        {!d.current && (
          <button type="button" class="btn btn-sm" disabled={busy} onClick={onSignOut}>
            {t('devices.signOut')}
          </button>
        )}
      </div>
    </li>
  );
}

/** First time a change can't reach an offline device directly: may the server keep it until then? */
export function KeepConsentSheet() {
  const offline = (devices.value ?? []).find((d) => !d.current && d.key && !d.online);
  const answer = (keep: 'yes' | 'no') => {
    setDeviceSync({ keep });
    keepQuestion.value = false;
    void syncDevices();
  };
  return (
    <Sheet
      open
      onClose={() => (keepQuestion.value = false)}
      title={t('keep.title')}
      footer={
        <>
          <button type="button" class="btn" onClick={() => answer('no')}>
            {t('keep.no')}
          </button>
          <button type="button" class="btn btn-primary" onClick={() => answer('yes')}>
            {t('keep.yes')}
          </button>
        </>
      }
    >
      <p>{t('keep.intro', { name: offline?.name || t('devices.unnamed') })}</p>
      <ul class="plain-list">
        <li>
          <strong>{t('keep.yes')}:</strong> {t('keep.yesText')}
        </li>
        <li>
          <strong>{t('keep.no')}:</strong> {t('keep.noText')}
        </li>
      </ul>
      <p class="muted small">{t('keep.later')}</p>
    </Sheet>
  );
}
