/* global module */
// Single Mail keys: "u" refreshes the mail list.

let api = null;

// Mail is "/", "/mail" and "/mail/...", each with an optional locale in front.
const MAIL_PATH = /^\/(?:[a-z]{2}(?:-[A-Z]{2})?(?:\/|$))?(?:mail(?:\/.*)?)?$/;

function onMail(path) {
  return typeof path === 'string' && MAIL_PATH.test(path);
}

module.exports = {
  activate(hostApi) {
    api = hostApi;
  },
  shortcuts: {
    refresh: {
      keys: 'u',
      label: 'Refresh the mail list',
      handler(context) {
        // A dialog, a menu or a popup is open: the key belongs to that.
        if (!context || context.layerOpen) return;
        if (!onMail(context.path)) return;

        api.lps.refreshMail().catch(() => api.toast.error('The mail list could not be refreshed'));
      },
    },
  },
};
