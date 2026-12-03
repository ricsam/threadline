import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "./primitives";
import "./bottom-sheet.css";

/** Thumb-friendly mobile bottom sheet built on Radix Dialog. */
export function BottomSheet({
  title,
  description,
  open,
  onOpenChange,
  headerAction,
  className = "",
  children,
}: {
  title: string;
  description?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  headerAction?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="sheet-overlay" />
        <Dialog.Content
          className={`sheet-content ${className}`}
          {...(!description ? { "aria-describedby": undefined } : {})}
        >
          <div className="sheet-handle-bar" aria-hidden="true">
            <span className="sheet-handle" />
          </div>
          <div className="sheet-header">
            <div className="sheet-heading">
              <Dialog.Title className="sheet-title">{title}</Dialog.Title>
              {description && <Dialog.Description className="sheet-description">{description}</Dialog.Description>}
            </div>
            <div className="sheet-header-actions">
              {headerAction}
              <Dialog.Close asChild>
                <Button type="button" variant="ghost" className="sheet-done-btn" aria-label={`Close ${title.toLowerCase()}`}>
                  <X size={16} strokeWidth={1.9} aria-hidden="true" />
                </Button>
              </Dialog.Close>
            </div>
          </div>
          <div className="sheet-body">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
