import { signal } from '@preact/signals';
import { requireSignIn } from '../data/session';
import { t } from '../i18n';
import { Icon } from './icons';

/** Areas members can give feedback on (same list as the backend's FEEDBACK_AREAS). */
export const FEEDBACK_AREAS = ['places', 'menus', 'recipes', 'nutrition', 'cook', 'plan', 'shopping', 'prices', 'devices', 'account', 'app', 'new'] as const;
export type FeedbackArea = (typeof FEEDBACK_AREAS)[number];

/** Open request for the feedback sheet (rendered by App from the contrib chunk). */
export const feedbackRequest = signal<{ area?: FeedbackArea } | null>(null);

export function openFeedback(area?: FeedbackArea) {
  if (requireSignIn('signin.reason.feedback')) feedbackRequest.value = { area };
}

/** Small "Feedback on this page" link at the end of a page. */
export function FeedbackLink({ area }: { area: FeedbackArea }) {
  return (
    <p class="feedback-link">
      <button type="button" class="link-btn" onClick={() => openFeedback(area)}>
        <Icon name="feedback" size={16} /> {t('feedback.link')}
      </button>
    </p>
  );
}
