/* global module */
// Test plugin for single keys: "h" shows a message, "Shift+H" shows the
// context the host passed, and "Escape" is declared to see a refused key.

let api = null;

function describe(context) {
  const selected = context.selectedEmailIds.length;
  const open = context.openEmailId ? 'one open' : 'none open';

  return `page ${context.path}, ${selected} selected, ${open}`;
}

module.exports = {
  activate(hostApi) {
    api = hostApi;
  },
  shortcuts: {
    hello: {
      keys: 'h',
      label: 'Say hello',
      handler(context) {
        // A dialog, a menu or a popup is open: the key belongs to that.
        if (!context || context.layerOpen) return;

        api.toast.info('Hello world');
      },
    },
    context: {
      keys: 'Shift+H',
      label: 'Show the key context',
      handler(context) {
        if (!context) return;

        api.toast.info(`${context.layerOpen ? 'A layer is open' : 'No layer is open'}: ${describe(context)}`);
      },
    },
    refused: {
      keys: 'Escape',
      label: 'A key the host refuses',
      handler() {},
    },
  },
};
