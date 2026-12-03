import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { createContext, useContext, type ComponentProps } from "react";
import "./dropdown-menu.css";

export { DropdownMenu };

/**
 * Where menus render. A modal surface such as the expanded issue panel provides
 * its own element: the menu primitives bundle their own focus-scope and
 * dismissable-layer copies, so a menu in the body would be fought by the
 * surface's focus trap and outside-pointer blocking. Elsewhere menus render in the body.
 */
export const MenuPortalContainer = createContext<HTMLElement | null>(null);

export function DropdownMenuContent({ className = "", ...props }: ComponentProps<typeof DropdownMenu.Content>) {
  const container = useContext(MenuPortalContainer);
  return <DropdownMenu.Portal container={container ?? undefined}>
    <DropdownMenu.Content sideOffset={6} collisionPadding={8} {...props}
      className={`dropdown-menu ${className}`} />
  </DropdownMenu.Portal>;
}

export function DropdownMenuSubContent({ className = "", ...props }: ComponentProps<typeof DropdownMenu.SubContent>) {
  const container = useContext(MenuPortalContainer);
  return <DropdownMenu.Portal container={container ?? undefined}>
    <DropdownMenu.SubContent sideOffset={6} collisionPadding={8} {...props}
      className={`dropdown-menu ${className}`} />
  </DropdownMenu.Portal>;
}
