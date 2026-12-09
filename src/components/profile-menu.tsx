import { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { ChevronsUpDown, KeyRound, LogOut, Settings } from "lucide-react";
import type { User } from "../../shared/types";
import { ThemeMenu } from "./theme-picker";
import { Avatar } from "./ui/avatar";
import { DropdownMenu, DropdownMenuContent } from "./ui/dropdown-menu";
import "./profile-menu.css";

export function ProfileMenu({ user, navigationOpen, onSignOut }: {
  user: User;
  navigationOpen: boolean;
  onSignOut: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => { setOpen(false); }, [pathname, navigationOpen]);

  return <DropdownMenu.Root open={open} onOpenChange={setOpen} modal={false}>
    <DropdownMenu.Trigger asChild>
      <button type="button" className="profile-menu-trigger" aria-label={`Account menu for ${user.name}`}>
        <Avatar name={user.name} id={user.id} />
        <span className="profile-menu-identity">
          <strong>{user.name}</strong><small>{user.role === "admin" ? "Administrator" : "Team member"}</small>
        </span>
        <ChevronsUpDown size={16} aria-hidden="true" />
      </button>
    </DropdownMenu.Trigger>
    <DropdownMenuContent className="profile-menu" side="top" align="start" aria-label="Account"
      onEscapeKeyDown={event => event.stopPropagation()}>
      <DropdownMenu.Label className="dropdown-menu-label profile-menu-label">
        <strong>{user.name}</strong><span>{user.email}</span>
      </DropdownMenu.Label>
      <DropdownMenu.Separator className="dropdown-menu-separator" />
      <DropdownMenu.Item asChild className="dropdown-menu-item">
        <NavLink to="/settings/api-access"><KeyRound size={16} aria-hidden="true" />API access</NavLink>
      </DropdownMenu.Item>
      {user.role === "admin" && <DropdownMenu.Item asChild className="dropdown-menu-item">
        <NavLink to="/admin"><Settings size={16} aria-hidden="true" />Administration</NavLink>
      </DropdownMenu.Item>}
      <ThemeMenu />
      <DropdownMenu.Separator className="dropdown-menu-separator" />
      <DropdownMenu.Item className="dropdown-menu-item" onSelect={onSignOut}>
        <LogOut size={16} aria-hidden="true" />Sign out
      </DropdownMenu.Item>
    </DropdownMenuContent>
  </DropdownMenu.Root>;
}
