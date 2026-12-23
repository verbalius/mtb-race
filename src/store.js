// localStorage can be blocked (private windows, sandboxed previews); the game should still run.
export const store = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* not saved */
    }
  },
};
