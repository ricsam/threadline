import * as Primitive from "@radix-ui/react-tooltip";
import { createContext, useContext, type ReactElement, type ReactNode } from "react";
import "./tooltip.css";

const TooltipProviderContext = createContext(false);

/** Mount once near the app root so large pages (such as boards) share one provider. */
export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <TooltipProviderContext.Provider value={true}>
      <Primitive.Provider delayDuration={350}>{children}</Primitive.Provider>
    </TooltipProviderContext.Provider>
  );
}

/** asChild preserves the original button, ref, styling and keyboard behavior. */
export function Tooltip({ content, children }: { content: ReactNode; children: ReactElement }) {
  const hasProvider = useContext(TooltipProviderContext);
  if (!content) return children;
  const tooltip = (
    <Primitive.Root>
      <Primitive.Trigger asChild>{children}</Primitive.Trigger>
      <Primitive.Portal>
        <Primitive.Content className="styled-tooltip" sideOffset={6} collisionPadding={8}>
          {content}
          <Primitive.Arrow className="styled-tooltip-arrow" />
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  );
  return hasProvider ? tooltip : <Primitive.Provider delayDuration={350}>{tooltip}</Primitive.Provider>;
}
