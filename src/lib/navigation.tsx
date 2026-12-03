import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { Menu } from "lucide-react";
import { useNotifications } from "./notifications";

export interface NavigationContextValue {
  desktop: boolean;
  open: boolean;
  openNavigation: () => void;
  registerMobileTrigger: (button: HTMLButtonElement | null, previous?: HTMLButtonElement | null) => void;
}

const NavigationContext = createContext<NavigationContextValue | null>(null);

export function NavigationProvider({
  desktop,
  open,
  openNavigation,
  mobileTriggerRef,
  children,
}: {
  desktop: boolean;
  open: boolean;
  openNavigation: () => void;
  mobileTriggerRef: RefObject<HTMLButtonElement | null>;
  children: ReactNode;
}) {
  const registerMobileTrigger = useCallback((button: HTMLButtonElement | null, previous?: HTMLButtonElement | null) => {
    if (button === null && previous && mobileTriggerRef.current !== previous) return;
    mobileTriggerRef.current = button;
  }, [mobileTriggerRef]);
  const value = useMemo(
    () => ({ desktop, open, openNavigation, registerMobileTrigger }),
    [desktop, open, openNavigation, registerMobileTrigger],
  );
  return (
    <NavigationContext.Provider value={value}>
      {children}
    </NavigationContext.Provider>
  );
}

export function useNavigation() {
  return useContext(NavigationContext);
}

/** Integrated top-left hamburger trigger for mobile collection and detail headers.
 * Eliminates the floating bottom-left button that overlapped cards and Safari chrome. */
export function MobileNavTrigger({ className = "" }: { className?: string }) {
  const nav = useNavigation();
  const { unreadCount } = useNotifications();
  const ref = useRef<HTMLButtonElement>(null);
  const register = nav?.registerMobileTrigger;
  useEffect(() => {
    if (!register) return;
    const button = ref.current;
    register(button);
    return () => {
      register(null, button);
    };
  }, [register]);
  if (!nav) return null;
  const label = unreadCount
    ? `Open navigation, ${unreadCount} unread notification${unreadCount === 1 ? "" : "s"}`
    : "Open navigation";
  return (
    <button
      ref={ref}
      type="button"
      className={`icon-button mobile-nav-trigger ${className}`}
      aria-label={label}
      aria-expanded={nav.open}
      aria-controls="workspace-navigation"
      onClick={nav.openNavigation}
    >
      <Menu size={18} strokeWidth={1.85} aria-hidden="true" />
      {unreadCount > 0 && <span className="menu-button-badge" aria-hidden="true" />}
    </button>
  );
}
