import { useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";

// Keep in sync with the mobile composer rules in styles.css.
const query = "(max-width: 767px)";
function subscribe(listener: () => void) {
  const media = window.matchMedia(query);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}

/** iOS resizes/pans the visual viewport for the keyboard, not the layout viewport. */
export function useMobileComposerViewport(enabled: boolean) {
  const mobile = useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
  const [viewport, setViewport] = useState<{ height: number; top: number }>();
  useEffect(() => {
    const visual = window.visualViewport;
    if (!enabled || !mobile || !visual) {
      setViewport(undefined);
      return;
    }
    const update = () => {
      // Let pinch zoom magnify the composer rather than shrinking its layout.
      // Clear keyboard geometry so it cannot stay frozen after keyboard dismissal.
      if (visual.scale !== 1) {
        setViewport(undefined);
        return;
      }
      const height = visual.height;
      const top = visual.offsetTop;
      setViewport(current => current?.height === height && current.top === top ? current : { height, top });
    };
    update();
    visual.addEventListener("resize", update);
    visual.addEventListener("scroll", update);
    return () => {
      visual.removeEventListener("resize", update);
      visual.removeEventListener("scroll", update);
    };
  }, [enabled, mobile]);
  const style = enabled && mobile && viewport ? {
    "--composer-height": `${viewport.height}px`,
    "--composer-top": `${viewport.top}px`,
  } as CSSProperties : undefined;
  return { mobile, style };
}
