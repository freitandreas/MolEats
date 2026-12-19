import { useState } from 'preact/hooks';
import { photoById } from '../../data/store';
import { hueFor, initials, photoUrl } from '../../domain/photos';

/** Profile picture, or initials on a colour derived from the user id. Decorative: the name is always shown or labelled nearby. */
export function Avatar(props: { userId?: string; name?: string; photoId?: string; size?: number; src?: string }) {
  const size = props.size ?? 32;
  const url = props.src ?? photoUrl(props.photoId ? photoById.value.get(props.photoId) : undefined, size * 2);
  const [failed, setFailed] = useState<string | null>(null);
  if (url && failed !== url) {
    return (
      <img
        class="avatar"
        src={url}
        width={size}
        height={size}
        alt=""
        loading="lazy"
        decoding="async"
        referrerpolicy="no-referrer"
        onError={() => setFailed(url)}
      />
    );
  }
  const hue = hueFor(props.userId || props.name || '');
  return (
    <span
      class="avatar avatar-initials"
      aria-hidden="true"
      style={{ width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.4)}px`, background: `hsl(${hue} 45% 45%)` }}
    >
      {initials(props.name)}
    </span>
  );
}
