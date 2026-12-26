/**
 * Tells whether an element is in sight, or as near to it as `how` says. When a browser has much to do it tells of two looks in one word: that it
 * was far, and that it is near. Only the last of them holds, and nothing more is told until that changes.
 */
export function watchSight(element: Element, tell: (isNear: boolean) => void, how?: IntersectionObserverInit): () => void {
  const observer = new IntersectionObserver((looks) => tell(looks.at(-1)!.isIntersecting), how);
  observer.observe(element);
  return () => observer.disconnect();
}
