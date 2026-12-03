import { useSyncExternalStore } from "react";
import { Check, ChevronDown, ChevronRight, Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "../lib/theme";
import { DropdownMenu, DropdownMenuContent, DropdownMenuSubContent } from "./ui/dropdown-menu";
import "./theme-picker.css";

const themes = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
] as const;

function ThemeOptions() {
  const { preference, setPreference } = useTheme();
  return <DropdownMenu.RadioGroup value={preference} aria-label="Appearance">
    {themes.map(({ value, label, icon: Icon }) => <DropdownMenu.RadioItem key={value} value={value}
      className="dropdown-menu-item" onSelect={() => setPreference(value)}>
      <Icon size={16} aria-hidden="true" /><span>{label}</span>
      <DropdownMenu.ItemIndicator className="dropdown-menu-trailing"><Check size={15} aria-hidden="true" /></DropdownMenu.ItemIndicator>
    </DropdownMenu.RadioItem>)}
  </DropdownMenu.RadioGroup>;
}

const inlineThemeQuery = "(max-width: 640px)";
function subscribeToWidth(onChange: () => void) {
  const media = matchMedia(inlineThemeQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}
const useInlineThemes = () => useSyncExternalStore(subscribeToWidth, () => matchMedia(inlineThemeQuery).matches);

/** Avoid a flyout wider than the viewport on phones. */
export function ThemeMenu() {
  const { preference, theme } = useTheme();
  const inline = useInlineThemes();
  const Icon = theme === "dark" ? Moon : Sun;
  if (inline) return <>
    <DropdownMenu.Separator className="dropdown-menu-separator" />
    <DropdownMenu.Label className="dropdown-menu-label">Appearance</DropdownMenu.Label>
    <ThemeOptions />
  </>;
  return <DropdownMenu.Sub>
    <DropdownMenu.SubTrigger className="dropdown-menu-item">
      <Icon size={16} aria-hidden="true" /><span>Appearance</span>
      <span className="dropdown-menu-trailing">{themes.find(option => option.value === preference)?.label}<ChevronRight size={14} aria-hidden="true" /></span>
    </DropdownMenu.SubTrigger>
    <DropdownMenuSubContent aria-label="Appearance" onEscapeKeyDown={event => event.stopPropagation()}>
      <ThemeOptions />
    </DropdownMenuSubContent>
  </DropdownMenu.Sub>;
}

/** Standalone picker for the sign-in page and quick-create window. */
export function ThemePicker() {
  const { preference, theme } = useTheme();
  const Icon = theme === "dark" ? Moon : Sun;
  return <div className="theme-picker">
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <button type="button" className="theme-picker-trigger" aria-label={`Appearance: ${preference}`}>
          <Icon size={16} aria-hidden="true" /><span>Appearance</span><ChevronDown size={14} aria-hidden="true" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenuContent align="end" aria-label="Appearance">
        <ThemeOptions />
      </DropdownMenuContent>
    </DropdownMenu.Root>
  </div>;
}
