/* global module */
// Single Mail keys: "u" goes back to the list from an open message and refreshes the list otherwise, "n"/"p" step through the open conversation,
// and "j"/"k" open the next or previous conversation while a message is open. "t" opens the tag menu of the open message, or of the ticked rows of the list.
// "Shift+C" opens a new message in a window of its own. "g" then "t" leaves "tag:" in the search box.
// "g" then "a" lists every message; it takes the place of the app's "g" then "a", which opens one folder (the Archive unless another is named).
// "*" then a letter ticks rows of the list, as Gmail: "a" all, "n" none, "r" read, "u" unread, "s" starred, "t" unstarred.

let api = null;

// Mail is "/", "/mail" and "/mail/...", each with an optional locale in front.
const MAIL_PATH = /^\/(?:[a-z]{2}(?:-[A-Z]{2})?(?:\/|$))?(?:mail(?:\/.*)?)?$/;

// The keys that are the plugin's only in a state, or in one of a list of states; in every other state they stay with the app.
const CONDITIONS = { listNext: 'message-open', listPrevious: 'message-open', tagMenu: ['message-open', 'rows-selected'] };

function onMail(path) {
  return typeof path === 'string' && MAIL_PATH.test(path);
}

// A dialog, a menu or a popup is open: the key belongs to that.
function applies(context) {
  return !!context && !context.layerOpen && onMail(context.path);
}

function step(call, direction) {
  return (context) => {
    if (!applies(context)) return;

    api.lps[call](direction).catch(() => {});
  };
}

function select(rule) {
  return (context) => {
    if (!applies(context)) return;

    api.lps.selectRows(rule).catch(() => {});
  };
}

module.exports = {
  // Returned and not caught: when the host refuses a condition the plugin must not start,
  // or "j" and "k" would be the plugin's in every state.
  activate(hostApi) {
    api = hostApi;

    return Promise.all(Object.entries(CONDITIONS).map(([keyId, state]) => api.lps.setKeyCondition(keyId, state)));
  },
  shortcuts: {
    refresh: {
      keys: 'u',
      label: 'Back to the list from an open message; refresh the mail list',
      handler(context) {
        if (!applies(context)) return;

        // As Gmail: with a message open "u" only goes back to the list.
        api.lps.closeMessage()
          .then((closed) => (closed ? undefined : api.lps.refreshMail()))
          .catch(() => api.toast.error('The mail list could not be refreshed'));
      },
    },
    conversationNext: { keys: 'n', label: 'Next message of the open conversation', handler: step('stepConversation', 'next') },
    conversationPrevious: { keys: 'p', label: 'Previous message of the open conversation', handler: step('stepConversation', 'previous') },
    listNext: { keys: 'j', label: 'Next conversation, while a message is open', handler: step('stepMailList', 'next') },
    listPrevious: { keys: 'k', label: 'Previous conversation, while a message is open', handler: step('stepMailList', 'previous') },
    composeWindow: {
      keys: 'Shift+C',
      label: 'New message in a window of its own',
      handler(context) {
        if (!applies(context)) return;

        api.lps.openComposeWindow()
          .then((opened) => (opened ? undefined : api.toast.error('The window for the new message could not be opened')))
          .catch(() => {});
      },
    },
    allMail: {
      keys: 'g a',
      label: 'All mail: every message outside Spam and Trash',
      handler(context) {
        if (!applies(context)) return;

        api.lps.goToAllMail().catch(() => {});
      },
    },
    tagSearch: {
      keys: 'g t',
      label: 'Search by tag: tag: in the search box',
      handler(context) {
        if (!applies(context)) return;

        api.lps.startTagSearch().catch(() => {});
      },
    },
    selectAll: { keys: '* a', label: 'Select all conversations', handler: select('all') },
    selectNone: { keys: '* n', label: 'Deselect all conversations', handler: select('none') },
    selectRead: { keys: '* r', label: 'Select read conversations', handler: select('read') },
    selectUnread: { keys: '* u', label: 'Select unread conversations', handler: select('unread') },
    selectStarred: { keys: '* s', label: 'Select starred conversations', handler: select('starred') },
    selectUnstarred: { keys: '* t', label: 'Select unstarred conversations', handler: select('unstarred') },
    tagMenu: {
      keys: 't',
      label: 'Tag menu of the open message, or of the ticked rows',
      handler(context) {
        if (!applies(context)) return;

        api.lps.openTagMenu().catch(() => {});
      },
    },
  },
};
