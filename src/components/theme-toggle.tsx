import { Monitor, Moon, Sun } from "lucide-react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useTheme, type Theme } from "@/lib/theme";

export function ThemeToggle() {
  const [theme, setTheme] = useTheme();
  return (
    <ToggleGroup type="single" variant="outline" size="sm" spacing={0} value={theme} onValueChange={(v) => v && setTheme(v as Theme)} aria-label="Theme">
      <ToggleGroupItem value="light" aria-label="Light theme"><Sun /></ToggleGroupItem>
      <ToggleGroupItem value="system" aria-label="Match system theme"><Monitor /></ToggleGroupItem>
      <ToggleGroupItem value="dark" aria-label="Dark theme"><Moon /></ToggleGroupItem>
    </ToggleGroup>
  );
}
