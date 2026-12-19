const listeners = new Set();

export function subscribePostPublishEvents(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function emitPostPublishEvent(event) {
  listeners.forEach((listener) => {
    try {
      listener(event);
    } catch (error) {
      console.warn('Post publish event listener failed:', error);
    }
  });
}
