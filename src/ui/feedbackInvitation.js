const DISMISSED_KEY = 'json-tools.feedback-invitation-dismissed';
const DURATION_MS = 5000;

export function showFeedbackInvitation(invitation, storage) {
  try {
    if (storage?.getItem(DISMISSED_KEY) === '1') return;
  } catch {
    // Keep the invitation usable if local storage is unavailable.
  }

  invitation.style.setProperty('--jt-feedback-duration', `${DURATION_MS}ms`);
  invitation.hidden = false;
  const timer = setTimeout(() => {
    invitation.hidden = true;
  }, DURATION_MS);

  invitation.querySelector('button').addEventListener('click', () => {
    clearTimeout(timer);
    invitation.hidden = true;
    try {
      storage?.setItem(DISMISSED_KEY, '1');
    } catch {
      // Dismiss for this view even if the preference cannot be saved.
    }
  });
}
