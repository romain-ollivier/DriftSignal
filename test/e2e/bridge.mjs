// Host-side bindings exist only in the isolated Playwright context.
export const invoke = (name, payload) => window.testInvoke(name, payload);
export const view = { theme: { enable: async () => {} }, getContext: async () => ({ extension: { issue: { key: await window.testIssueKey() } } }) };
export const router = { open: url => window.testOpenSource(url) };
const subscriptions = new Map();
export const realtime = {
  async subscribeGlobal(channel, receive) {
    subscriptions.set(channel, receive);
    return { unsubscribe: () => subscriptions.delete(channel) };
  },
};
export const rovo = {
  isEnabled: async () => true,
  async open(agent) {
    const delivery = await window.testRovo(agent);
    if (delivery) await subscriptions.get(delivery.channel)?.(delivery.event);
  },
};
